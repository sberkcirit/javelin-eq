//! Finds the pitch of a voice and changes it, for autotune and for a deeper or higher voice.

use crate::dsp::{glide, keeps, part, Biquad, Fx, Line, Shape};

/// The pitch, by comparing the voice with itself a moment earlier (McLeod's method) at a low sample rate.
pub struct Detector {
    first: usize,
    cut: [Biquad; 2],
    every: usize,
    skip: usize,
    ring: Vec<f32>,
    at: usize,
    hop: usize,
    wait: usize,
    flat: Vec<f32>,
    score: Vec<f32>,
    /// The repeat time in samples of the original rate; the best guess where there is no clear pitch.
    pub period: f32,
    pub voiced: bool,
    /// Sounds with less power than this have no pitch.
    pub least: f32,
    /// The power heard last.
    pub power: f32,
}
part!(Detector: power cut skip ring at wait period voiced);
impl Detector {
    pub fn new(rate: f32) -> Self {
        Self::between(65.0, 700.0, 0.024, rate)
    }
    /// For notes from `low` to `high` Hz. A longer `window` in seconds is steadier and slower.
    pub fn between(low: f32, high: f32, window: f32, rate: f32) -> Self {
        let every = (rate / 12000.0).round().max(1.0) as usize;
        let slow = rate / every as f32;
        let (longest, window) = ((slow / low) as usize + 2, (window * slow) as usize);
        let cut = Biquad::new(Shape::HighCut, 2200.0, 0.707, rate);
        Self {
            first: (longest as f32 * low / high) as usize,
            cut: [cut.clone(), cut],
            every,
            skip: 0,
            ring: vec![0.0; longest + window],
            at: 0,
            hop: (0.005 * slow) as usize,
            wait: 0,
            flat: vec![0.0; longest + window],
            score: vec![0.0; longest],
            period: rate / 150.0,
            voiced: false,
            least: 1e-6,
            power: 0.0,
        }
    }
    #[inline]
    pub fn run(&mut self, x: f32) {
        let x = self.cut.iter_mut().fold(x, |x, b| b.run(x));
        self.skip += 1;
        if self.skip < self.every {
            return;
        }
        self.skip = 0;
        self.ring[self.at] = x;
        self.at = if self.at + 1 == self.ring.len() { 0 } else { self.at + 1 };
        self.wait += 1;
        if self.wait >= self.hop {
            self.wait = 0;
            self.find();
        }
    }
    fn find(&mut self) {
        let len = self.ring.len();
        let (old, new) = (&self.ring[self.at..], &self.ring[..self.at]);
        self.flat[..old.len()].copy_from_slice(old);
        self.flat[old.len()..].copy_from_slice(new);
        let longest = self.score.len();
        let recent = &self.flat[longest..];
        let energy: f32 = recent.iter().map(|v| v * v).sum();
        self.power = energy / len as f32;
        if self.power < self.least {
            self.voiced = false;
            return;
        }
        let first = self.first;
        for lag in first - 1..longest {
            let past = &self.flat[longest - lag..len - lag];
            let (mut same, mut power) = (0.0, 0.0);
            for (a, b) in recent.iter().zip(past) {
                same += a * b;
                power += b * b;
            }
            self.score[lag] = 2.0 * same / (energy + power + 1e-9);
        }
        let s = &self.score;
        let peak = |l: &usize| s[*l] >= s[l - 1] && s[*l] > s[l + 1];
        let Some(best) = (first..longest - 1).filter(peak).map(|l| s[l]).max_by(f32::total_cmp) else {
            self.voiced = false;
            return;
        };
        // The first peak that is nearly as good: a later one is the same pitch an octave down.
        let lag = (first..longest - 1).filter(peak).find(|l| s[*l] >= best * 0.9).unwrap_or(first);
        let (a, b, c) = (s[lag - 1], s[lag], s[lag + 1]);
        let bend = a - 2.0 * b + c;
        let fine = if bend < -1e-6 { (0.5 * (a - c) / bend).clamp(-0.5, 0.5) } else { 0.0 };
        self.period = (lag as f32 + fine) * self.every as f32;
        self.voiced = b > 0.6;
    }
}

/// Reads the voice faster or slower than it comes in. To stay close to it, the reading point now and
/// then jumps by whole repeats of the voice, which are not heard.
pub struct Shifter {
    line: Line,
    back: f32,
    old: f32,
    fade: f32,
    step: f32,
    near: f32,
    far: f32,
}
part!(Shifter: line back old fade);
impl Shifter {
    pub fn new(rate: f32) -> Self {
        let fade = 0.005 * rate;
        Self { line: Line::new(0.08 * rate), back: fade * 1.1 + 4.0, old: 0.0, fade: 0.0, step: 1.0 / fade, near: fade * 1.1 + 4.0, far: 0.06 * rate }
    }
    #[inline]
    pub fn run(&mut self, x: f32, ratio: f32, period: f32) -> f32 {
        self.line.push(x);
        self.back += 1.0 - ratio;
        self.old += 1.0 - ratio;
        if self.fade <= 0.0 {
            let jump = if self.back < self.near {
                period * ((self.near - self.back) / period).ceil().max(1.0)
            } else if self.back - period > self.near + 1.0 {
                -period * ((self.back - self.near - 1.0) / period).floor()
            } else {
                0.0
            };
            if jump != 0.0 {
                self.old = self.back;
                self.back = (self.back + jump).clamp(self.near, self.far);
                self.fade = 1.0;
            }
        }
        let y = self.line.read(self.back);
        if self.fade <= 0.0 {
            return y;
        }
        self.fade -= self.step;
        let t = self.fade.max(0.0);
        y + (self.line.read(self.old) - y) * t * t * (3.0 - 2.0 * t)
    }
}

/// A deeper or higher voice.
pub struct Pitch {
    find: Detector,
    shift: Shifter,
    ratio: f32,
}
impl Pitch {
    pub fn new(semitones: f32, rate: f32) -> Self {
        Self { find: Detector::new(rate), shift: Shifter::new(rate), ratio: 2f32.powf(semitones.clamp(-12.0, 12.0) / 12.0) }
    }
}
part!(Pitch: find shift);
impl Fx for Pitch {
    keeps!();
    fn late(&self) -> f32 {
        self.shift.back
    }
    fn run(&mut self, x: f32) -> f32 {
        self.find.run(x);
        self.shift.run(x, self.ratio, self.find.period)
    }
}

/// Autotune: pulls the voice to the nearest note of a scale.
pub struct Tune {
    find: Detector,
    shift: Shifter,
    rate: f32,
    amount: f32,
    notes: [bool; 12],
    ratio: f32,
    want: f32,
    seen: (f32, bool),
    glide: f32,
}
impl Tune {
    /// `key`: 0 is every note, 1 to 12 the major scales from C, 13 to 24 the minor ones.
    pub fn new(amount: f32, key: u32, rate: f32) -> Self {
        let scale: &[u32] = match key {
            1..=12 => &[0, 2, 4, 5, 7, 9, 11],
            13..=24 => &[0, 2, 3, 5, 7, 8, 10],
            _ => &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        };
        let mut notes = [false; 12];
        for n in scale {
            notes[((n + (key + 11) % 12) % 12) as usize] = true;
        }
        Self { find: Detector::new(rate), shift: Shifter::new(rate), rate, amount, notes, ratio: 1.0, want: 1.0, seen: (0.0, false), glide: glide(12.0, rate) }
    }
    fn target(&self) -> f32 {
        if !self.find.voiced {
            return 1.0;
        }
        let note = 69.0 + 12.0 * (self.rate / self.find.period / 440.0).log2(); // 60 is C
        let near = (note.round() as i32 - 6..=note.round() as i32 + 6)
            .filter(|n| self.notes[n.rem_euclid(12) as usize])
            .min_by(|a, b| (*a as f32 - note).abs().total_cmp(&(*b as f32 - note).abs()));
        near.map_or(1.0, |n| 2f32.powf((n as f32 - note) * self.amount / 12.0))
    }
}
// Not what it has `seen`, so that another key is used at once.
part!(Tune: find shift ratio want);
impl Fx for Tune {
    keeps!();
    fn late(&self) -> f32 {
        self.shift.back
    }
    fn run(&mut self, x: f32) -> f32 {
        self.find.run(x);
        let now = (self.find.period, self.find.voiced);
        if now != self.seen {
            self.seen = now;
            self.want = self.target();
        }
        self.ratio += (self.want - self.ratio) * self.glide;
        self.shift.run(x, self.ratio, self.find.period)
    }
}

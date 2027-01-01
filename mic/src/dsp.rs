//! The effects that work on one sample at a time. All levels are peak levels in full scale.

use std::{any::Any, arch::x86_64::*, f64::consts::PI};

pub trait Fx: Send + Any {
    fn run(&mut self, x: f32) -> f32;
    /// Goes on from where `old`, the same effect with other settings, is now: with its echoes, its levels
    /// and so on. Without this, turning a knob would start the sound anew at every step. Needs no memory.
    fn keep(&mut self, _old: &dyn Any) {}
    /// How many samples ago what comes out now went in.
    fn late(&self) -> f32 {
        0.0
    }
    /// The note it hears in Hz, 0 without one. None for all but the tuner.
    fn note(&self) -> Option<f32> {
        None
    }
}

/// What an effect remembers of the sound so far. Its settings are not a part of that.
pub trait Part {
    fn carry(&mut self, old: &Self);
}
macro_rules! plain { ($($t:ty)*) => { $(impl Part for $t { #[inline] fn carry(&mut self, old: &Self) { *self = *old; } })* } }
plain!(f32 f64 bool u32 u64 usize);
impl<T: Part, const N: usize> Part for [T; N] {
    fn carry(&mut self, old: &Self) {
        self.iter_mut().zip(old).for_each(|(a, b)| a.carry(b));
    }
}
/// Another number of parts belongs to something else, and starts anew.
impl<T: Part> Part for Vec<T> {
    fn carry(&mut self, old: &Self) {
        if self.len() == old.len() {
            self.iter_mut().zip(old).for_each(|(a, b)| a.carry(b));
        }
    }
}
impl<T: Part> Part for Option<T> {
    fn carry(&mut self, old: &Self) {
        if let (Some(a), Some(b)) = (self, old) {
            a.carry(b);
        }
    }
}
impl<A: Part, B: Part> Part for (A, B) {
    fn carry(&mut self, old: &Self) {
        self.0.carry(&old.0);
        self.1.carry(&old.1);
    }
}
impl<A: Part, B: Part, C: Part> Part for (A, B, C) {
    fn carry(&mut self, old: &Self) {
        self.0.carry(&old.0);
        self.1.carry(&old.1);
        self.2.carry(&old.2);
    }
}
/// The fields that are remembered.
macro_rules! part {
    ($t:ty: $($field:tt)*) => {
        impl $crate::dsp::Part for $t {
            fn carry(&mut self, old: &Self) {
                $($crate::dsp::Part::carry(&mut self.$field, &old.$field);)*
            }
        }
    };
}
macro_rules! keeps {
    () => {
        fn keep(&mut self, old: &dyn std::any::Any) {
            if let Some(old) = old.downcast_ref::<Self>() {
                $crate::dsp::Part::carry(self, old);
            }
        }
    };
}
pub(crate) use {keeps, part};

/// Very small numbers are slow to calculate with. This rounds them to zero until dropped.
pub struct NoDenormals(u32);
#[allow(deprecated)]
impl NoDenormals {
    pub fn new() -> Self {
        unsafe {
            let old = _mm_getcsr();
            _mm_setcsr(old | 0x8040);
            Self(old)
        }
    }
}
impl Default for NoDenormals {
    fn default() -> Self {
        Self::new()
    }
}
#[allow(deprecated)]
impl Drop for NoDenormals {
    fn drop(&mut self) {
        unsafe { _mm_setcsr(self.0) }
    }
}

pub fn gain(db: f32) -> f32 {
    10f32.powf(db / 20.0)
}
pub fn db(level: f32) -> f32 {
    20.0 * level.max(1e-6).log10()
}
/// How much of the way a one-pole smoother goes in one sample.
pub fn glide(ms: f32, rate: f32) -> f32 {
    1.0 - (-1000.0 / (ms * rate)).exp()
}

#[derive(Clone, Copy)]
pub enum Shape {
    LowCut,
    HighCut,
    Band,
    Peak(f64),
    Low(f64),
    High(f64),
}

/// A second-order filter, from the RBJ audio EQ cookbook.
#[derive(Clone)]
pub struct Biquad {
    c: [f64; 5],
    s: [f64; 2],
}
impl Biquad {
    pub fn new(shape: Shape, hz: f32, q: f64, rate: f32) -> Self {
        let w = 2.0 * PI * (hz as f64 / rate as f64).min(0.49);
        let (cos, alpha) = (w.cos(), w.sin() / (2.0 * q));
        let (b0, b1, b2, a0, a1, a2) = match shape {
            Shape::LowCut => ((1.0 + cos) / 2.0, -1.0 - cos, (1.0 + cos) / 2.0, 1.0 + alpha, -2.0 * cos, 1.0 - alpha),
            Shape::HighCut => ((1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0, 1.0 + alpha, -2.0 * cos, 1.0 - alpha),
            Shape::Band => (alpha, 0.0, -alpha, 1.0 + alpha, -2.0 * cos, 1.0 - alpha),
            Shape::Peak(db) => {
                let a = 10f64.powf(db / 40.0);
                (1.0 + alpha * a, -2.0 * cos, 1.0 - alpha * a, 1.0 + alpha / a, -2.0 * cos, 1.0 - alpha / a)
            }
            Shape::Low(db) | Shape::High(db) => {
                let a = 10f64.powf(db / 40.0);
                let r = 2.0 * a.sqrt() * alpha;
                let s = if matches!(shape, Shape::Low(_)) { 1.0 } else { -1.0 };
                (
                    a * ((a + 1.0) - s * (a - 1.0) * cos + r),
                    s * 2.0 * a * ((a - 1.0) - s * (a + 1.0) * cos),
                    a * ((a + 1.0) - s * (a - 1.0) * cos - r),
                    (a + 1.0) + s * (a - 1.0) * cos + r,
                    -s * 2.0 * ((a - 1.0) + s * (a + 1.0) * cos),
                    (a + 1.0) + s * (a - 1.0) * cos - r,
                )
            }
        };
        Self { c: [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0], s: [0.0; 2] }
    }
}
part!(Biquad: s);
impl Fx for Biquad {
    keeps!();
    #[inline]
    fn run(&mut self, x: f32) -> f32 {
        let (x, [b0, b1, b2, a1, a2]) = (x as f64, self.c);
        let y = b0 * x + self.s[0];
        self.s = [b1 * x - a1 * y + self.s[1], b2 * x - a2 * y];
        y as f32
    }
}

/// Follows the peaks: up at once, down slowly.
pub struct Follower {
    level: f32,
    fall: f32,
}
part!(Follower: level);
impl Follower {
    pub fn new(ms: f32, rate: f32) -> Self {
        Self { level: 0.0, fall: 1.0 - glide(ms, rate) }
    }
    #[inline]
    pub fn run(&mut self, x: f32) -> f32 {
        self.level = x.abs().max(self.level * self.fall);
        self.level
    }
}

/// Mutes the pauses between words.
pub struct Gate {
    level: Follower,
    open: f32,
    close: f32,
    hold: u32,
    left: u32,
    gain: f32,
    up: f32,
    down: f32,
}
impl Gate {
    pub fn new(threshold: f32, rate: f32) -> Self {
        Self {
            level: Follower::new(15.0, rate),
            open: gain(threshold),
            close: gain(threshold - 5.0),
            hold: (0.18 * rate) as u32,
            left: 0,
            gain: 0.0,
            up: glide(1.5, rate),
            down: glide(60.0, rate),
        }
    }
}
part!(Gate: level left gain);
impl Fx for Gate {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let level = self.level.run(x);
        if level > self.open || (self.left > 0 && level > self.close) {
            self.left = self.hold;
        } else {
            self.left = self.left.saturating_sub(1);
        }
        self.gain += if self.left > 0 { (1.0 - self.gain) * self.up } else { -self.gain * self.down };
        x * self.gain
    }
}

pub struct Eq(Vec<Biquad>);
impl Eq {
    /// Bands of a shape (0 a peak, 1 a low shelf, 2 a high shelf, 3 a low cut, 4 a high cut), frequency, gain and Q.
    pub fn new(cut: f32, bands: &[[f32; 4]], rate: f32) -> Self {
        let shape = |kind: f32, db: f64| match kind as i32 {
            1 => Shape::Low(db),
            2 => Shape::High(db),
            3 => Shape::LowCut,
            4 => Shape::HighCut,
            _ => Shape::Peak(db),
        };
        let cut = (cut >= 20.0).then(|| Biquad::new(Shape::LowCut, cut, 0.707, rate));
        let bands = bands.iter().filter(|b| b[0] >= 3.0 || b[2].abs() > 0.04).map(|[kind, hz, db, q]| Biquad::new(shape(*kind, *db as f64), *hz, *q as f64, rate));
        Self(cut.into_iter().chain(bands).collect())
    }
}
part!(Eq: 0);
impl Fx for Eq {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        self.0.iter_mut().fold(x, |x, b| b.run(x))
    }
}

/// Turns the highs down for as long as an "s" is much louder than the rest of the voice.
pub struct DeEsser {
    detect: [Biquad; 2],
    low: f32,
    split: f32,
    hiss: Follower,
    all: Follower,
    limit: f32,
    gain: f32,
    attack: f32,
    release: f32,
}
impl DeEsser {
    pub fn new(amount: f32, rate: f32) -> Self {
        let cut = Biquad::new(Shape::LowCut, 5000.0, 0.707, rate);
        Self {
            detect: [cut.clone(), cut],
            low: 0.0,
            split: 1.0 - (-2.0 * std::f32::consts::PI * 4000.0 / rate).exp(),
            hiss: Follower::new(8.0, rate),
            all: Follower::new(25.0, rate),
            limit: 0.7 * (0.12f32 / 0.7).powf(amount),
            gain: 1.0,
            attack: glide(0.6, rate),
            release: glide(40.0, rate),
        }
    }
}
part!(DeEsser: detect low hiss all gain);
impl Fx for DeEsser {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let hiss = self.detect.iter_mut().fold(x, |x, b| b.run(x));
        let (hiss, all) = (self.hiss.run(hiss), self.all.run(x));
        let want = if hiss > 1e-4 { (self.limit * all / hiss).clamp(0.12, 1.0) } else { 1.0 };
        self.gain += (want - self.gain) * if want < self.gain { self.attack } else { self.release };
        self.low += (x - self.low) * self.split;
        x - (x - self.low) * (1.0 - self.gain)
    }
}

pub struct Compressor {
    level: Follower,
    threshold: f32,
    slope: f32,
    makeup: f32,
    cut: f32, // dB
    attack: f32,
    release: f32,
}
impl Compressor {
    pub fn new(threshold: f32, ratio: f32, makeup: f32, rate: f32) -> Self {
        Self {
            level: Follower::new(20.0, rate),
            threshold,
            slope: 1.0 - 1.0 / ratio.max(1.0),
            makeup,
            cut: 0.0,
            attack: glide(5.0, rate),
            release: glide(120.0, rate),
        }
    }
}
part!(Compressor: level cut);
impl Fx for Compressor {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        const KNEE: f32 = 8.0;
        let over = db(self.level.run(x)) - self.threshold;
        let want = self.slope
            * if over <= -KNEE / 2.0 {
                0.0
            } else if over < KNEE / 2.0 {
                (over + KNEE / 2.0).powi(2) / (2.0 * KNEE)
            } else {
                over
            };
        self.cut += (want - self.cut) * if want > self.cut { self.attack } else { self.release };
        x * gain(self.makeup - self.cut)
    }
}

/// Compresses the lows, the middle and the highs apart, so that a loud one does not turn the others down.
pub struct Multiband {
    low: [Biquad; 2],
    rest: [Biquad; 2],
    // Both halves of the upper split, on the lows too: without them the bands would not add up again.
    turn: [[Biquad; 2]; 2],
    mid: [Biquad; 2],
    high: [Biquad; 2],
    bands: [Compressor; 3],
    makeup: f32,
}
impl Multiband {
    pub fn new(amounts: [f32; 3], makeup: f32, rate: f32) -> Self {
        let two = |shape, hz| {
            let b = Biquad::new(shape, hz, std::f64::consts::FRAC_1_SQRT_2, rate);
            [b.clone(), b]
        };
        let (split, upper) = (200.0, 3000.0);
        Self {
            low: two(Shape::HighCut, split),
            rest: two(Shape::LowCut, split),
            turn: [two(Shape::HighCut, upper), two(Shape::LowCut, upper)],
            mid: two(Shape::HighCut, upper),
            high: two(Shape::LowCut, upper),
            // The highs of a voice are quieter, so theirs starts lower.
            bands: [(amounts[0], -34.0), (amounts[1], -32.0), (amounts[2], -42.0)].map(|(a, t)| Compressor::new(t, 1.0 / (1.0 - 0.8 * a), 0.0, rate)),
            makeup: gain(makeup),
        }
    }
}
part!(Multiband: low rest turn mid high bands);
impl Fx for Multiband {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let through = |b: &mut [Biquad; 2], x: f32| b.iter_mut().fold(x, |x, b| b.run(x));
        let (low, rest) = (through(&mut self.low, x), through(&mut self.rest, x));
        let low = through(&mut self.turn[0], low) + through(&mut self.turn[1], low);
        let split = [low, through(&mut self.mid, rest), through(&mut self.high, rest)];
        self.bands.iter_mut().zip(split).map(|(c, x)| c.run(x)).sum::<f32>() * self.makeup
    }
}

/// Louder or quieter, nothing else.
pub struct Volume(pub f32);
impl Fx for Volume {
    fn run(&mut self, x: f32) -> f32 {
        x * self.0
    }
}

/// Worse on purpose: 0 a walkie-talkie, 1 a megaphone, 2 a poor microphone.
pub struct Distortion {
    before: Vec<Biquad>,
    clip: Option<Saturator>,
    after: Vec<Biquad>,
    held: f32,
    phase: f32,
    step: f32, // of a sample of the poor microphone
    levels: f32,
    level: f32,
    wet: f32,
}
impl Distortion {
    pub fn new(kind: u32, amount: f32, rate: f32) -> Self {
        let b = |shape, hz, q| Biquad::new(shape, hz, q, rate);
        let (low, high) = (|hz| b(Shape::LowCut, hz, 0.8), |hz| b(Shape::HighCut, hz, 0.8));
        let poor = 14000.0 * 0.35f32.powf(amount); // samples a second
        let (before, clip, after, level) = match kind {
            0 => (vec![low(450.0), low(450.0)], Some(0.35 + 0.65 * amount), vec![high(2700.0), high(2700.0)], 1.3),
            1 => (vec![low(550.0), b(Shape::Peak(9.0), 1500.0, 1.2)], Some(0.5 + 0.5 * amount), vec![high(4200.0), low(400.0)], 1.0),
            _ => (vec![low(150.0), high(poor * 0.45)], None, vec![high(poor * 0.7)], 1.0),
        };
        Self {
            before,
            clip: clip.map(Saturator::new),
            after,
            held: 0.0,
            phase: 0.0,
            step: (poor / rate).min(1.0),
            levels: 2f32.powf(8.0 - 3.0 * amount),
            level,
            wet: (amount * 2.0).min(1.0),
        }
    }
}
part!(Distortion: before clip after held phase);
impl Fx for Distortion {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let y = self.before.iter_mut().fold(x, |x, b| b.run(x));
        let y = if let Some(clip) = &mut self.clip {
            clip.run(y)
        } else {
            self.phase += self.step;
            if self.phase >= 1.0 {
                self.phase -= 1.0;
                self.held = (y * self.levels).round() / self.levels;
            }
            self.held
        };
        let y = self.after.iter_mut().fold(y, |x, b| b.run(x));
        x * (1.0 - self.wet) + y * self.level * self.wet
    }
}

/// Warmth: soft clipping. Integrating between two samples keeps most of the harsh aliasing out.
pub struct Saturator {
    drive: f64,
    level: f64,
    bias: f64,
    last: (f64, f64),
}
impl Saturator {
    pub fn new(amount: f32) -> Self {
        let drive = 10f64.powf(amount as f64 * 28.0 / 20.0);
        // About as loud as before for a voice peaking at a quarter of full scale.
        Self { drive, level: 0.25 / (0.25 * drive).tanh() * 10f64.powf(-0.3 * amount as f64), bias: 0.0, last: (0.0, 0.0) }
    }
    /// With so much gain into it, for a guitar. A bias bends one half of the wave more, as a tube does.
    pub fn driven(db: f32, bias: f64) -> Self {
        let drive = 10f64.powf(db as f64 / 20.0);
        Self { drive, level: 0.25 / (0.25 * drive).tanh(), bias, last: (bias, bias.cosh().ln()) }
    }
}
impl Part for Saturator {
    fn carry(&mut self, old: &Self) {
        let x = (old.last.0 - old.bias) / old.drive * self.drive + self.bias; // the same sample, driven as here
        self.last = (x, x.abs() + (-2.0 * x.abs()).exp().ln_1p() - std::f64::consts::LN_2);
    }
}
impl Fx for Saturator {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let x = x as f64 * self.drive + self.bias;
        let area = x.abs() + (-2.0 * x.abs()).exp().ln_1p() - std::f64::consts::LN_2; // of tanh
        let step = x - self.last.0;
        let y = if step.abs() > 1e-4 { (area - self.last.1) / step } else { ((x + self.last.0) / 2.0).tanh() } - self.bias.tanh();
        self.last = (x, area);
        (y * self.level) as f32
    }
}

/// A ring of past samples that can be read between two of them.
pub struct Line {
    buf: Vec<f32>,
    at: usize,
}
impl Part for Line {
    /// A longer or shorter one takes the latest samples that fit.
    fn carry(&mut self, old: &Self) {
        let (own, other) = (self.buf.len() - 1, old.buf.len() - 1);
        if own == other {
            self.buf.copy_from_slice(&old.buf);
            self.at = old.at;
            return;
        }
        self.at = own;
        for k in 0..=own.min(other) {
            self.buf[own - k] = old.buf[old.at.wrapping_sub(k) & other];
        }
    }
}
impl Line {
    pub fn new(samples: f32) -> Self {
        Self { buf: vec![0.0; (samples.max(0.0) as usize + 8).next_power_of_two()], at: 0 }
    }
    #[inline]
    pub fn push(&mut self, x: f32) {
        self.at = (self.at + 1) & (self.buf.len() - 1);
        self.buf[self.at] = x;
    }
    /// 0 is the sample pushed last. Cubic interpolation needs the samples from 1 up to be there.
    #[inline]
    pub fn read(&self, back: f32) -> f32 {
        let back = back.clamp(1.0, self.buf.len() as f32 - 4.0);
        let (i, t) = (back as usize, back.fract());
        let v = |k: usize| self.buf[self.at.wrapping_sub(k) & (self.buf.len() - 1)];
        let (a, b, c, d) = (v(i - 1), v(i), v(i + 1), v(i + 2));
        b + 0.5 * t * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a)))
    }
}

pub struct Chorus {
    line: Line,
    rate: f32,
    phase: [f32; 2],
    wet: f32,
}
impl Chorus {
    pub fn new(amount: f32, rate: f32) -> Self {
        Self { line: Line::new(0.04 * rate), rate, phase: [0.0, 0.4], wet: amount * 0.8 }
    }
}
part!(Chorus: line phase);
impl Fx for Chorus {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        self.line.push(x);
        let mut wet = 0.0;
        for (phase, (hz, ms)) in self.phase.iter_mut().zip([(0.6, 14.0), (0.85, 21.0)]) {
            *phase = (*phase + hz / self.rate).fract();
            let swing = 1.0 - (*phase * 4.0 - 2.0).abs(); // a triangle from -1 to 1
            wet += self.line.read((ms + 3.0 * swing) * self.rate / 1000.0);
        }
        (x + wet * self.wet * 0.7) / (1.0 + self.wet * 0.5)
    }
}

/// An echo whose repeats get darker, like on tape.
pub struct Delay {
    line: Line,
    time: f32,
    feedback: f32,
    wet: f32,
    tone: [Biquad; 2],
}
impl Delay {
    pub fn new(ms: f32, feedback: f32, wet: f32, rate: f32) -> Self {
        let time = ms / 1000.0 * rate;
        Self {
            line: Line::new(time + 4.0),
            time,
            feedback: feedback.min(0.92),
            wet,
            tone: [Biquad::new(Shape::LowCut, 120.0, 0.6, rate), Biquad::new(Shape::HighCut, 5500.0, 0.6, rate)],
        }
    }
}
part!(Delay: line tone);
impl Fx for Delay {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let echo = self.line.read(self.time - 1.0); // read before the push, so one sample older
        let back = self.tone.iter_mut().fold(x + echo * self.feedback, |x, b| b.run(x));
        self.line.push(back);
        x + echo * self.wet
    }
}

/// A room, after Jezar's public domain Freeverb.
pub struct Reverb {
    combs: Vec<(Vec<f32>, usize, f32)>,
    passes: Vec<(Vec<f32>, usize)>,
    feedback: f32,
    damp: f32,
    wet: f32,
}
impl Reverb {
    pub fn new(size: f32, wet: f32, rate: f32) -> Self {
        let feedback = 0.68 + 0.29 * size;
        let line = |n: f32| vec![0.0; (n * rate / 44100.0) as usize + 1];
        Self {
            combs: [1116., 1188., 1277., 1356., 1422., 1491., 1557., 1617.].map(|n| (line(n), 0, 0.0)).into(),
            passes: [556., 441., 341., 225.].map(|n| (line(n), 0)).into(),
            feedback,
            damp: 1.0 - (-2.0 * std::f32::consts::PI * 5000.0 / rate).exp(),
            wet: wet * 0.14 * (1.0 - feedback * feedback).sqrt(), // a longer room is not a louder one
        }
    }
}
part!(Reverb: combs passes);
impl Fx for Reverb {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let mut wet = 0.0;
        for (buf, at, low) in &mut self.combs {
            let y = buf[*at];
            *low += (y - *low) * self.damp;
            buf[*at] = x + *low * self.feedback;
            *at = if *at + 1 == buf.len() { 0 } else { *at + 1 };
            wet += y;
        }
        for (buf, at) in &mut self.passes {
            let y = buf[*at];
            buf[*at] = wet + y * 0.5;
            wet = y - wet;
            *at = if *at + 1 == buf.len() { 0 } else { *at + 1 };
        }
        x + wet * self.wet
    }
}

/// Robot: the voice opens and closes the bands of a buzzing tone.
pub struct Robot {
    bands: Vec<([Biquad; 2], [Biquad; 2], f32)>,
    smooth: f32,
    phase: f32,
    step: f32,
    noise: u32,
    wet: f32,
}
impl Robot {
    pub fn new(hz: f32, wet: f32, rate: f32) -> Self {
        const N: usize = 18;
        let bands = (0..N).map(|i| {
            let hz = 110.0 * 70f32.powf(i as f32 / (N - 1) as f32); // up to 7.7 kHz
            let b = Biquad::new(Shape::Band, hz, 4.2, rate);
            ([b.clone(), b.clone()], [b.clone(), b], 0.0)
        });
        Self { bands: bands.collect(), smooth: glide(6.0, rate), phase: 0.0, step: hz / rate, noise: 1, wet }
    }
}
part!(Robot: bands phase noise);
impl Fx for Robot {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        self.phase += self.step;
        let mut saw = 2.0 * self.phase - 1.0;
        if self.phase >= 1.0 {
            self.phase -= 1.0;
            saw = 2.0 * self.phase - 1.0;
        }
        // Rounds the corner of the saw, which would alias.
        let t = if self.phase < self.step { self.phase / self.step } else { (self.phase - 1.0) / self.step + 1.0 };
        if self.phase < self.step {
            saw -= 2.0 * t - t * t - 1.0;
        } else if self.phase > 1.0 - self.step {
            saw -= t * t;
        }
        self.noise = self.noise.wrapping_mul(1664525).wrapping_add(1013904223);
        let tone = saw + (self.noise >> 8) as f32 / (1 << 24) as f32 * 0.5 - 0.25; // some noise, for s and t
        let mut wet = 0.0;
        for (voice, carrier, level) in &mut self.bands {
            let v = voice.iter_mut().fold(x, |x, b| b.run(x));
            *level += (v.abs() - *level) * self.smooth;
            wet += carrier.iter_mut().fold(tone, |x, b| b.run(x)) * *level;
        }
        x * (1.0 - self.wet) + wet * 26.0 * self.wet
    }
}

/// The last in the chain, always on: looks ahead a moment so that no peak passes the ceiling.
pub struct Limiter {
    line: Vec<f32>,
    gains: Vec<f32>,
    sum: f64,
    at: usize,
    least: std::collections::VecDeque<(u64, f32)>,
    now: u64,
    held: f32,
    release: f32,
}
pub const CEILING: f32 = 0.891; // -1 dB
impl Limiter {
    pub fn new(rate: f32) -> Self {
        let n = (0.0015 * rate) as usize + 1;
        Self {
            line: vec![0.0; n],
            gains: vec![1.0; n],
            sum: n as f64,
            at: 0,
            least: std::collections::VecDeque::with_capacity(n + 2),
            now: 0,
            held: 1.0,
            release: glide(80.0, rate),
        }
    }
}
impl Part for Limiter {
    fn carry(&mut self, old: &Self) {
        if self.line.len() == old.line.len() {
            self.line.carry(&old.line);
            self.gains.carry(&old.gains);
            self.least.clear(); // has the room already
            self.least.extend(&old.least);
            (self.sum, self.at, self.now, self.held) = (old.sum, old.at, old.now, old.held);
        }
    }
}
impl Fx for Limiter {
    keeps!();
    fn late(&self) -> f32 {
        self.line.len() as f32
    }
    fn run(&mut self, x: f32) -> f32 {
        let n = self.line.len();
        let want = if x.abs() > CEILING { CEILING / x.abs() } else { 1.0 };
        // The least gain wanted in the last n + 1 samples; its average over n is there in time for each peak.
        while self.least.back().is_some_and(|b| b.1 >= want) {
            self.least.pop_back();
        }
        self.least.push_back((self.now, want));
        if self.least[0].0 + (n as u64) < self.now {
            self.least.pop_front();
        }
        self.now += 1;
        let least = self.least[0].1;
        self.held = least.min(self.held + (1.0 - self.held) * self.release);
        self.sum += (self.held - self.gains[self.at]) as f64;
        self.gains[self.at] = self.held;
        let y = std::mem::replace(&mut self.line[self.at], x);
        self.at = if self.at + 1 == n { 0 } else { self.at + 1 };
        (y * (self.sum / n as f64) as f32).clamp(-CEILING, CEILING)
    }
}

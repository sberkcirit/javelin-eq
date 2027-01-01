//! The guitar effects. The amp and the pedals are filters around soft clipping, so nothing here is late.

use crate::{dsp::*, pitch::*};
use std::f32::consts::TAU;

/// One after the other.
pub struct Series(Vec<Box<dyn Fx>>);
impl Fx for Series {
    fn keep(&mut self, old: &dyn std::any::Any) {
        if let Some(old) = old.downcast_ref::<Self>().filter(|o| o.0.len() == self.0.len()) {
            self.0.iter_mut().zip(&old.0).for_each(|(a, b)| a.keep(&**b));
        }
    }
    #[inline]
    fn run(&mut self, x: f32) -> f32 {
        self.0.iter_mut().fold(x, |x, f| f.run(x))
    }
}
/// Puts filters and other stages in a row.
struct Row {
    fx: Vec<Box<dyn Fx>>,
    rate: f32,
}
impl Row {
    fn new(rate: f32) -> Self {
        Self { fx: vec![], rate }
    }
    fn add(mut self, f: impl Fx + 'static) -> Self {
        self.fx.push(Box::new(f));
        self
    }
    fn filter(self, shape: Shape, hz: f32, q: f64) -> Self {
        let rate = self.rate;
        self.add(Biquad::new(shape, hz, q, rate))
    }
    fn low_cut(self, hz: f32) -> Self {
        self.filter(Shape::LowCut, hz, 0.707)
    }
    fn high_cut(self, hz: f32) -> Self {
        self.filter(Shape::HighCut, hz, 0.707)
    }
    fn peak(self, hz: f32, db: f64, q: f64) -> Self {
        self.filter(Shape::Peak(db), hz, q)
    }
    fn clip(self, db: f32, bias: f64) -> Self {
        self.add(Saturator::driven(db, bias))
    }
    fn level(self, db: f32) -> Self {
        self.add(Volume(gain(db)))
    }
    fn done(self) -> Series {
        Series(self.fx)
    }
}
/// From `a` to `b`, by how it is heard.
fn between(a: f32, b: f32, at: f32) -> f32 {
    a * (b / a).powf(at)
}

/// Overdrive (0), distortion (1) and fuzz (2). `drive` and `tone` go from 0 to 1.
pub fn pedal(kind: u32, drive: f32, tone: f32, rate: f32) -> Series {
    let row = Row::new(rate);
    match kind {
        // The lows stay cleaner than the rest and come back afterwards.
        0 => row.filter(Shape::Low(-9.0), 350.0, 0.6).peak(750.0, 3.0, 0.6).clip(6.0 + 28.0 * drive, 0.12).low_cut(30.0)
            .filter(Shape::Low(6.0), 300.0, 0.6).high_cut(between(1600.0, 7000.0, tone)).level(-1.0 - 5.0 * drive),
        1 => row.low_cut(110.0).peak(900.0, 4.0, 0.7).clip(22.0 + 30.0 * drive, 0.05).low_cut(40.0).high_cut(9000.0).clip(8.0, 0.0)
            .peak(450.0, -3.0, 0.8).high_cut(between(1800.0, 8000.0, tone)).level(-7.0 - 2.0 * drive),
        _ => row.high_cut(5000.0).clip(34.0 + 30.0 * drive, 0.35).low_cut(45.0).peak(650.0, -6.0, 0.7)
            .high_cut(between(1200.0, 6500.0, tone)).level(-7.0),
    }
    .done()
}

/// A guitar amp without its speaker: clean (0), crunch (1) or lead (2). Everything from 0 to 1; a tone of 0.5 is flat.
pub fn amp(kind: u32, drive: f32, [low, mid, high]: [f32; 3], rate: f32) -> Series {
    let row = Row::new(rate);
    let row = match kind {
        0 => row.low_cut(50.0).clip(1.0 + 15.0 * drive, 0.08).low_cut(30.0).level(1.0 - 4.0 * drive),
        1 => row.low_cut(90.0).filter(Shape::High(4.0), 1500.0, 0.6).clip(14.0 + 24.0 * drive, 0.15).low_cut(40.0).high_cut(8000.0).clip(3.0, 0.0).level(-3.0 - 4.0 * drive),
        // Two stages, and less lows into them, so that it stays tight.
        _ => row.low_cut(130.0).peak(800.0, 4.0, 0.6).clip(24.0 + 26.0 * drive, 0.1).low_cut(80.0).high_cut(6500.0).clip(12.0, 0.1).low_cut(40.0).level(-7.0 - 2.0 * drive),
    };
    let tone = |at: f32, db: f64| (at as f64 * 2.0 - 1.0) * db;
    row.filter(Shape::Low(tone(low, 12.0)), 150.0, 0.7).peak(600.0, tone(mid, 10.0), 0.6).filter(Shape::High(tone(high, 12.0)), 2500.0, 0.7).done()
}

/// More of everything into what follows, a little warmer and brighter, as the preamp of an old tape echo.
pub fn boost(amount: f32, rate: f32) -> Series {
    Row::new(rate).low_cut(45.0).filter(Shape::Low(1.5), 180.0, 0.7).filter(Shape::High(2.0), 2200.0, 0.6).clip(4.0, 0.12).low_cut(30.0).level(1.0 + 14.0 * amount).done()
}

/// The speaker of a guitar amp with a microphone before it: a small open one (0), two (1) or four in a closed
/// box (2). `edge` is where the microphone is, from the middle of the cone (0) to its edge (1).
pub fn cabinet(kind: u32, edge: f32, rate: f32) -> Series {
    let row = Row::new(rate);
    // Its resonance, the dip of the box, the places where the cone starts to move in parts, and where it gives up.
    let row = match kind {
        0 => row.low_cut(95.0).peak(120.0, 3.0, 1.6).peak(240.0, 1.5, 1.0).peak(520.0, -2.5, 1.1).peak(1150.0, 2.0, 1.2).peak(2100.0, 3.0, 2.0).peak(2900.0, 3.5, 2.6)
            .peak(3700.0, -2.5, 3.5).peak(4500.0, 2.5, 3.0).filter(Shape::HighCut, 5400.0, 0.9).high_cut(6200.0),
        1 => row.low_cut(75.0).peak(105.0, 3.5, 1.6).peak(210.0, 1.0, 1.0).peak(430.0, -3.0, 1.0).peak(1100.0, 2.5, 1.1).peak(2400.0, 3.5, 2.2).peak(3200.0, 3.5, 2.8)
            .peak(3900.0, -3.0, 3.5).peak(4700.0, 2.0, 3.0).filter(Shape::HighCut, 5100.0, 0.9).high_cut(5800.0),
        _ => row.low_cut(68.0).peak(92.0, 4.5, 1.7).peak(160.0, 1.5, 1.2).peak(400.0, -3.5, 1.1).peak(1000.0, 2.0, 1.2).peak(2600.0, 4.0, 2.2).peak(3400.0, 3.5, 3.0)
            .peak(4100.0, -3.5, 3.5).peak(4800.0, 1.5, 3.0).filter(Shape::HighCut, 4900.0, 0.9).high_cut(5500.0),
    };
    // Off the middle the highs are gone first, and what is left sounds fuller.
    let bright = 4.0 - 13.0 * edge as f64;
    row.filter(Shape::High(bright), 2300.0, 0.6).peak(300.0, 2.5 * edge as f64 - 0.5, 0.8).high_cut(between(9000.0, 4200.0, edge)).level(-1.0 + 2.0 * edge)
        .add(Walls::new(kind, rate))
        .done()
}
/// What comes back from the walls of the box and the floor a moment later. It is what makes a speaker sound like an object.
struct Walls {
    line: Line,
    taps: [(f32, f32); 5],
    dull: Biquad,
}
impl Walls {
    fn new(kind: u32, rate: f32) -> Self {
        let size = [0.8, 1.0, 1.25][kind.min(2) as usize];
        let taps = [(0.43, 0.16), (0.97, -0.13), (1.71, 0.10), (3.1, -0.07), (5.3, 0.05)].map(|(ms, level)| (ms * size * rate / 1000.0, level));
        Self { line: Line::new(0.008 * rate), taps, dull: Biquad::new(Shape::HighCut, 3200.0, 0.707, rate) }
    }
}
part!(Walls: line dull);
impl Fx for Walls {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        self.line.push(x);
        let back = self.taps.iter().map(|&(at, level)| self.line.read(at) * level).sum();
        x + self.dull.run(back)
    }
}

/// The reverb in the back of an old amp: two springs. A sound runs along them again and again, and its highs
/// arrive after its lows, which is where the drip comes from.
pub struct Spring {
    springs: [Coil; 2],
    before: [Biquad; 2],
    after: Biquad,
    wet: f32,
}
struct Coil {
    line: Line,
    back: f32,
    feedback: f32,
    bends: Vec<(Vec<f32>, usize)>,
    dull: Biquad,
}
part!(Coil: line bends dull);
impl Spring {
    pub fn new(size: f32, wet: f32, rate: f32) -> Self {
        let seconds = 1.0 + 3.0 * size;
        let coil = |ms: f32, bends: usize| {
            let step = (rate / 8600.0).round().max(1.0) as usize;
            Coil { line: Line::new(0.06 * rate), back: ms * rate / 1000.0, feedback: -(10f32.powf(-3.0 * (ms + 4.0) / 1000.0 / seconds)), bends: vec![(vec![0.0; 2 * step], 0); bends], dull: Biquad::new(Shape::HighCut, 4300.0, 0.6, rate) }
        };
        Self {
            springs: [coil(33.0, 44), coil(41.0, 52)],
            before: [Biquad::new(Shape::LowCut, 160.0, 0.707, rate), Biquad::new(Shape::HighCut, 4200.0, 0.707, rate)],
            after: Biquad::new(Shape::Peak(3.0), 1800.0, 0.6, rate),
            wet: wet * 1.5 * (1.0 - 10f32.powf(-6.0 * 0.041 / seconds)).sqrt(), // longer is not louder
        }
    }
}
part!(Spring: springs before after);
impl Fx for Spring {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let hit = self.before.iter_mut().fold(x, |x, f| f.run(x));
        let sum = self.springs.iter_mut().map(|c| c.run(hit)).sum();
        x + self.after.run(sum) * self.wet
    }
}
impl Coil {
    #[inline]
    fn run(&mut self, x: f32) -> f32 {
        const BEND: f32 = 0.6;
        // Each bend holds the highs back a little longer than the lows.
        let mut y = x + self.line.read(self.back) * self.feedback;
        for (buf, at) in &mut self.bends {
            let step = buf.len() / 2;
            let (was_in, was_out) = (buf[*at], buf[step + *at]);
            let out = BEND * (y - was_out) + was_in;
            buf[*at] = y;
            buf[step + *at] = out;
            *at = if *at + 1 == step { 0 } else { *at + 1 };
            y = out;
        }
        let y = self.dull.run(y);
        self.line.push(y);
        y
    }
}

/// A filter that opens with each note, as a foot on a wah pedal would.
pub struct Wah {
    level: Follower,
    open: f32,
    sense: f32,
    wet: f32,
    rate: f32,
    up: f32,
    down: f32,
    s: [f32; 2],
}
impl Wah {
    pub fn new(sense: f32, wet: f32, rate: f32) -> Self {
        Self { level: Follower::new(60.0, rate), open: 0.0, sense: gain(8.0 + 28.0 * sense), wet, rate, up: glide(12.0, rate), down: glide(110.0, rate), s: [0.0; 2] }
    }
}
part!(Wah: level open s);
impl Fx for Wah {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let want = (self.level.run(x) * self.sense).min(1.0);
        self.open += (want - self.open) * if want > self.open { self.up } else { self.down };
        // A state variable filter, which can be moved at every sample.
        let g = (std::f32::consts::PI * (380.0 * (1.0 + 5.0 * self.open * self.open) / self.rate).min(0.45)).tan();
        let k = 1.0 / 4.0;
        let band = (self.s[0] + g * (x - self.s[1])) / (1.0 + g * (g + k));
        let low = self.s[1] + g * band;
        self.s = [2.0 * band - self.s[0], 2.0 * low - self.s[1]];
        x * (1.0 - self.wet) + (band * 0.9 + low * 0.25) * self.wet
    }
}

/// A slow wave for everything that sways.
struct Sway {
    phase: f32,
    step: f32,
}
part!(Sway: phase);
impl Sway {
    fn new(hz: f32, rate: f32) -> Self {
        Self { phase: 0.0, step: hz / rate }
    }
    /// From -1 to 1.
    #[inline]
    fn next(&mut self) -> f32 {
        self.phase = (self.phase + self.step).fract();
        (self.phase * TAU).sin()
    }
}

pub struct Tremolo(Sway, f32);
impl Tremolo {
    pub fn new(hz: f32, depth: f32, rate: f32) -> Self {
        Self(Sway::new(hz, rate), depth)
    }
}
part!(Tremolo: 0);
impl Fx for Tremolo {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        x * (1.0 - self.1 * (0.5 + 0.5 * self.0.next()))
    }
}

pub struct Phaser {
    sway: Sway,
    s: [f32; 6],
    last: f32,
    wet: f32,
    rate: f32,
}
impl Phaser {
    pub fn new(hz: f32, amount: f32, rate: f32) -> Self {
        Self { sway: Sway::new(hz, rate), s: [0.0; 6], last: 0.0, wet: amount, rate }
    }
}
part!(Phaser: sway s last);
impl Fx for Phaser {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let hz = 700.0 * 3f32.powf(self.sway.next());
        let t = (std::f32::consts::PI * (hz / self.rate).min(0.45)).tan();
        let a = (t - 1.0) / (t + 1.0);
        let mut y = x + self.last * 0.45 * self.wet;
        for s in &mut self.s {
            let out = a * y + *s;
            *s = y - a * out;
            y = out;
        }
        self.last = y;
        (x + y * self.wet) / (1.0 + 0.4 * self.wet)
    }
}

pub struct Flanger {
    sway: Sway,
    line: Line,
    wet: f32,
    ms: f32,
}
impl Flanger {
    pub fn new(hz: f32, amount: f32, rate: f32) -> Self {
        Self { sway: Sway::new(hz, rate), line: Line::new(0.012 * rate), wet: amount, ms: rate / 1000.0 }
    }
}
part!(Flanger: sway line);
impl Fx for Flanger {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        let y = self.line.read((0.8 + 2.2 * (1.0 + self.sway.next())) * self.ms);
        self.line.push(x + y * 0.6 * self.wet);
        (x + y * 0.8 * self.wet) / (1.0 + 0.4 * self.wet)
    }
}

/// Adds the same note an octave lower. The guitar itself is not late.
pub struct Octave {
    find: Detector,
    shift: Shifter,
    soft: Biquad,
    wet: f32,
}
impl Octave {
    pub fn new(wet: f32, rate: f32) -> Self {
        Self { find: Detector::new(rate), shift: Shifter::new(rate), soft: Biquad::new(Shape::HighCut, 1200.0, 0.707, rate), wet }
    }
}
part!(Octave: find shift soft);
impl Fx for Octave {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        self.find.run(x);
        let low = self.shift.run(x, 0.5, self.find.period);
        (x + self.soft.run(low) * self.wet) / (1.0 + 0.3 * self.wet)
    }
}

/// Changes nothing and tells which note it hears.
pub struct Tuner {
    find: Detector,
    rate: f32,
    /// How loud it was when that last changed, and for how many samples it has not.
    power: f32,
    still: f32,
}
impl Tuner {
    pub fn new(rate: f32) -> Self {
        // From a slack low C to a sharp E on a violin.
        let mut find = Detector::between(50.0, 900.0, 0.04, rate);
        find.least = 1e-8; // a thin string on a quiet input
        Self { find, rate, power: 0.0, still: 0.0 }
    }
    /// The hum of the mains, 50 or 60 Hz and what is above those, which unlike a string does not die away.
    /// No string is as low as 58 Hz: that is the hum too, or the end of a note in it.
    fn hum(&self, hz: f32) -> bool {
        hz < 58.0 || [50.0, 60.0].iter().any(|mains| {
            let times = (hz / mains).round();
            (1.0..=3.0).contains(&times) && self.still > 0.5 * self.rate && (hz / mains / times - 1.0).abs() < 0.002
        })
    }
}
part!(Tuner: find power still);
impl Fx for Tuner {
    keeps!();
    fn run(&mut self, x: f32) -> f32 {
        self.find.run(x);
        let power = self.find.power;
        if power > self.power * 1.17 || power < self.power / 1.17 {
            (self.power, self.still) = (power, 0.0);
        } else {
            self.still += 1.0;
        }
        x
    }
    fn note(&self) -> Option<f32> {
        let hz = self.rate / self.find.period;
        Some(if self.find.voiced && !self.hum(hz) { hz } else { 0.0 })
    }
}

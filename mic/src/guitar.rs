//! The guitar effects. The amp and the pedals are filters around soft clipping, so nothing here is late.

use crate::{dsp::*, pitch::*};
use std::f32::consts::TAU;

/// One after the other.
pub struct Series(Vec<Box<dyn Fx>>);
impl Fx for Series {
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

/// The speaker of a guitar amp: a small open one (0), two (1) or four in a closed box (2).
pub fn cabinet(kind: u32, rate: f32) -> Series {
    let row = Row::new(rate);
    match kind {
        0 => row.low_cut(110.0).peak(180.0, 2.5, 1.2).peak(500.0, -2.0, 0.9).peak(2400.0, 4.0, 1.1).high_cut(5200.0).high_cut(5600.0),
        1 => row.low_cut(85.0).peak(130.0, 3.0, 1.2).peak(420.0, -3.0, 0.9).peak(2700.0, 4.5, 1.2).high_cut(4900.0).high_cut(5200.0),
        _ => row.low_cut(75.0).peak(105.0, 4.5, 1.3).peak(400.0, -4.0, 0.8).peak(3000.0, 4.0, 1.3).high_cut(4500.0).high_cut(4800.0),
    }
    .done()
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
impl Fx for Wah {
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
impl Fx for Tremolo {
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
impl Fx for Phaser {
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
impl Fx for Flanger {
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
impl Fx for Octave {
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
}
impl Tuner {
    pub fn new(rate: f32) -> Self {
        Self { find: Detector::new(rate), rate }
    }
}
impl Fx for Tuner {
    fn run(&mut self, x: f32) -> f32 {
        self.find.run(x);
        x
    }
    fn note(&self) -> Option<f32> {
        Some(if self.find.voiced { self.rate / self.find.period } else { 0.0 })
    }
}

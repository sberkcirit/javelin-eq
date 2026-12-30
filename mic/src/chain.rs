use crate::{
    dsp::*,
    levels::Tops,
    pitch::{Pitch, Tune},
};

/// The effects in the order they are listed, one a line: its name, then its numbers.
pub struct Chain {
    source: Source,
    fx: Vec<Box<dyn Fx>>,
    limiter: Limiter,
    /// The highest samples since they were last taken.
    pub tops: Tops,
}
enum Source {
    Left,
    Right,
    Both,
}

impl Chain {
    pub fn new(settings: &str, rate: f32, stereo: bool) -> Self {
        let rate = if rate.is_finite() { rate.clamp(8000.0, 384000.0) } else { 48000.0 };
        let mut source = if stereo { Source::Both } else { Source::Left };
        let mut fx: Vec<Box<dyn Fx>> = vec![];
        for line in settings.lines().take(64) {
            let mut words = line.split_whitespace();
            let name = words.next().unwrap_or("");
            let v: Vec<f32> = words.map(|w| w.parse().unwrap_or(f32::NAN)).collect();
            // Missing, broken or extreme numbers must not reach an effect.
            let n = |i: usize, low: f32, high: f32| v.get(i).copied().filter(|v| v.is_finite()).unwrap_or(low).clamp(low, high);
            fx.push(match name {
                "input" => {
                    source = match (stereo, v.first()) {
                        (true, Some(2.0)) => Source::Right,
                        (true, Some(3.0)) => Source::Both,
                        _ => Source::Left,
                    };
                    continue;
                }
                "gate" => Box::new(Gate::new(n(0, -80.0, 0.0), rate)),
                "eq" => Box::new(Eq::new(n(0, 0.0, 400.0), n(1, -18.0, 18.0), n(2, -18.0, 18.0), n(3, -18.0, 18.0), rate)),
                "deess" => Box::new(DeEsser::new(n(0, 0.0, 1.0), rate)),
                "comp" => Box::new(Compressor::new(n(0, -60.0, 0.0), n(1, 1.0, 20.0), n(2, 0.0, 24.0), rate)),
                "warm" => Box::new(Saturator::new(n(0, 0.0, 1.0))),
                "tune" => Box::new(Tune::new(n(0, 0.0, 1.0), n(1, 0.0, 24.0) as u32, rate)),
                "pitch" => Box::new(Pitch::new(v.first().copied().filter(|v| v.is_finite()).unwrap_or(0.0), rate)),
                "robot" => Box::new(Robot::new(n(0, 40.0, 400.0), n(1, 0.0, 1.0), rate)),
                "chorus" => Box::new(Chorus::new(n(0, 0.0, 1.0), rate)),
                "delay" => Box::new(Delay::new(n(0, 20.0, 2000.0), n(1, 0.0, 0.92), n(2, 0.0, 1.0), rate)),
                "reverb" => Box::new(Reverb::new(n(0, 0.0, 1.0), n(1, 0.0, 1.0), rate)),
                _ => continue,
            });
        }
        Self { source, fx, limiter: Limiter::new(rate), tops: Tops::default() }
    }
    #[inline]
    pub fn run(&mut self, left: f32, right: f32) -> f32 {
        let x = match self.source {
            Source::Left => left,
            Source::Right => right,
            Source::Both => (left + right) / 2.0,
        };
        let x = if x.is_finite() { x.clamp(-8.0, 8.0) } else { 0.0 };
        let tops = &mut self.tops;
        tops.ends[0] = tops.ends[0].max(x.abs());
        let mut y = x;
        for (i, f) in self.fx.iter_mut().enumerate() {
            let before = y.abs();
            y = f.run(y);
            if let Some(t) = tops.stages.get_mut(i) {
                *t = [t[0].max(before), t[1].max(y.abs())];
            }
        }
        let y = self.limiter.run(if y.is_finite() { y } else { 0.0 });
        tops.ends[1] = tops.ends[1].max(y.abs());
        y
    }
}

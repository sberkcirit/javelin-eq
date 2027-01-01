use crate::{
    dsp::*,
    guitar::*,
    levels::{Tops, LIST},
    pitch::{Pitch, Tune},
};
use std::any::Any;

/// The effects in the order they are listed, one a line: its name, then its numbers. `input` says
/// what they run on and how loud it goes in; a second one starts another list, and the two voices are
/// added together. `mute` leaves nothing of a voice.
pub struct Chain {
    voices: Vec<Voice>,
    limiter: Limiter,
    rate: f32,
    /// The highest samples since they were last taken.
    pub tops: Tops,
}
struct Voice {
    source: Source,
    gain: f32,
    fx: Vec<Box<dyn Fx>>,
}
enum Source {
    Left,
    Right,
    Both,
}

impl Chain {
    pub fn new(settings: &str, rate: f32, stereo: bool) -> Self {
        let rate = if rate.is_finite() { rate.clamp(8000.0, 384000.0) } else { 48000.0 };
        let mut voices = vec![Voice { source: if stereo { Source::Both } else { Source::Left }, gain: 1.0, fx: vec![] }];
        let mut chosen = false;
        for line in settings.lines().take(64) {
            let mut words = line.split_whitespace();
            let name = words.next().unwrap_or("");
            let v: Vec<f32> = words.map(|w| w.parse().unwrap_or(f32::NAN)).collect();
            // Missing, broken or extreme numbers must not reach an effect.
            let n = |i: usize, low: f32, high: f32| v.get(i).copied().filter(|v| v.is_finite()).unwrap_or(low).clamp(low, high);
            let effect: Box<dyn Fx> = match name {
                "input" => {
                    let source = match (stereo, v.first()) {
                        (true, Some(2.0)) => Source::Right,
                        (true, Some(3.0)) => Source::Both,
                        _ => Source::Left,
                    };
                    let gain = v.get(1).copied().filter(|v| v.is_finite()).unwrap_or(1.0).clamp(0.0, 4.0);
                    if !chosen {
                        (voices[0].source, voices[0].gain) = (source, gain);
                    } else if stereo && voices.len() < 2 {
                        voices.push(Voice { source, gain, fx: vec![] });
                    } else {
                        break; // there is no other input
                    }
                    chosen = true;
                    continue;
                }
                "gate" => Box::new(Gate::new(n(0, -80.0, 0.0), rate)),
                "eq" => {
                    let whole = |b: &&[f32]| b.iter().all(|v| v.is_finite());
                    let bands: Vec<_> = v.get(1..).unwrap_or(&[]).chunks_exact(4).take(9).filter(whole)
                        .map(|b| [b[0], b[1].clamp(20.0, 20000.0), b[2].clamp(-18.0, 18.0), b[3].clamp(0.1, 10.0)])
                        .collect();
                    Box::new(Eq::new(n(0, 0.0, 400.0), &bands, rate))
                }
                "deess" => Box::new(DeEsser::new(n(0, 0.0, 1.0), rate)),
                "comp" => Box::new(Compressor::new(n(0, -60.0, 0.0), n(1, 1.0, 20.0), n(2, 0.0, 24.0), rate)),
                "multi" => Box::new(Multiband::new([n(0, 0.0, 1.0), n(1, 0.0, 1.0), n(2, 0.0, 1.0)], n(3, 0.0, 24.0), rate)),
                "dist" => Box::new(Distortion::new(n(0, 0.0, 2.0) as u32, n(1, 0.0, 1.0), rate)),
                "vol" => Box::new(Volume(gain(v.first().copied().filter(|v| v.is_finite()).unwrap_or(0.0).clamp(-24.0, 24.0)))),
                "warm" => Box::new(Saturator::new(n(0, 0.0, 1.0))),
                "tune" => Box::new(Tune::new(n(0, 0.0, 1.0), n(1, 0.0, 24.0) as u32, rate)),
                "pitch" => Box::new(Pitch::new(v.first().copied().filter(|v| v.is_finite()).unwrap_or(0.0), rate)),
                "robot" => Box::new(Robot::new(n(0, 40.0, 400.0), n(1, 0.0, 1.0), rate)),
                "chorus" => Box::new(Chorus::new(n(0, 0.0, 1.0), rate)),
                "delay" => Box::new(Delay::new(n(0, 20.0, 2000.0), n(1, 0.0, 0.92), n(2, 0.0, 1.0), rate)),
                "reverb" => Box::new(Reverb::new(n(0, 0.0, 1.0), n(1, 0.0, 1.0), rate)),
                "mute" => Box::new(Volume(0.0)),
                "tuner" => Box::new(Tuner::new(rate)),
                "wah" => Box::new(Wah::new(n(0, 0.0, 1.0), n(1, 0.0, 1.0), rate)),
                "octave" => Box::new(Octave::new(n(0, 0.0, 1.0), rate)),
                "over" => Box::new(pedal(0, n(0, 0.0, 1.0), n(1, 0.0, 1.0), rate)),
                "hard" => Box::new(pedal(1, n(0, 0.0, 1.0), n(1, 0.0, 1.0), rate)),
                "fuzz" => Box::new(pedal(2, n(0, 0.0, 1.0), n(1, 0.0, 1.0), rate)),
                "amp" => Box::new(amp(n(0, 0.0, 2.0) as u32, n(1, 0.0, 1.0), [n(2, 0.0, 1.0), n(3, 0.0, 1.0), n(4, 0.0, 1.0)], rate)),
                "cab" => Box::new(cabinet(n(0, 0.0, 2.0) as u32, v.get(1).copied().filter(|v| v.is_finite()).unwrap_or(0.3).clamp(0.0, 1.0), rate)),
                "boost" => Box::new(boost(n(0, 0.0, 1.0), rate)),
                "spring" => Box::new(Spring::new(n(0, 0.0, 1.0), n(1, 0.0, 1.0), rate)),
                "trem" => Box::new(Tremolo::new(n(0, 0.1, 20.0), n(1, 0.0, 1.0), rate)),
                "phaser" => Box::new(Phaser::new(n(0, 0.02, 10.0), n(1, 0.0, 1.0), rate)),
                "flanger" => Box::new(Flanger::new(n(0, 0.02, 10.0), n(1, 0.0, 1.0), rate)),
                _ => continue,
            };
            voices.last_mut().unwrap().fx.push(effect);
        }
        Self { voices, limiter: Limiter::new(rate), rate, tops: Tops::default() }
    }
    /// Goes on from where `old` is, so that only what was changed sounds different. Needs no memory.
    pub fn keep(&mut self, old: &Self) {
        if self.rate != old.rate {
            return;
        }
        for (voice, old) in self.voices.iter_mut().zip(&old.voices) {
            for i in 0..voice.fx.len() {
                // The same one of its kind: others may have been added, taken away or moved.
                let kind = |f: &Box<dyn Fx>| (&**f as &dyn Any).type_id();
                let own = kind(&voice.fx[i]);
                let nth = voice.fx[..i].iter().filter(|f| kind(f) == own).count();
                if let Some(old) = old.fx.iter().filter(|f| kind(f) == own).nth(nth) {
                    voice.fx[i].keep(&**old);
                }
            }
        }
        self.limiter.keep(&old.limiter);
    }
    /// How long each voice takes through all of it just now, in ms.
    pub fn late(&self) -> [f32; 2] {
        std::array::from_fn(|i| {
            let own = self.voices.get(i).map_or(0.0, |v| v.fx.iter().map(|f| f.late()).sum::<f32>());
            (own + self.limiter.late()) * 1000.0 / self.rate
        })
    }
    /// The note each voice's tuner hears, in Hz; 0 without one.
    pub fn notes(&self) -> [f32; 2] {
        std::array::from_fn(|i| self.voices.get(i).and_then(|v| v.fx.iter().find_map(|f| f.note())).unwrap_or(0.0))
    }
    #[inline]
    pub fn run(&mut self, left: f32, right: f32) -> f32 {
        let tops = &mut self.tops;
        let mut sum = 0.0;
        for ((voice, stages), ends) in self.voices.iter_mut().zip(tops.stages.chunks_mut(LIST)).zip(&mut tops.ends) {
            let x = match voice.source {
                Source::Left => left,
                Source::Right => right,
                Source::Both => (left + right) / 2.0,
            };
            let x = x * voice.gain;
            let mut y = if x.is_finite() { x.clamp(-8.0, 8.0) } else { 0.0 };
            ends[0] = ends[0].max(y.abs());
            for (i, f) in voice.fx.iter_mut().enumerate() {
                let before = y.abs();
                y = f.run(y);
                if let Some(t) = stages.get_mut(i) {
                    *t = [t[0].max(before), t[1].max(y.abs())];
                }
            }
            let y = if y.is_finite() { y } else { 0.0 };
            ends[1] = ends[1].max(y.abs());
            sum += y;
        }
        self.limiter.run(sum)
    }
}

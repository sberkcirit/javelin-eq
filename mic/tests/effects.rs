use javelin_mic::{chain::Chain, dsp::*, pitch::Detector};
use std::f32::consts::PI;

const RATE: f32 = 48000.0;
const ALL: &str = "gate -50\ntune 1 0\npitch -3\neq 80 1 180 3 0.707 0 1000 -2 0.6 2 5000 4 0.707\ndeess 0.6\ncomp -24 4 6\nmulti 0.4 0.4 0.4 4\nwarm 0.5\ndist 1 0.3\nvol -3\nrobot 110 0.4\nchorus 0.5\ndelay 300 0.5 0.4\nreverb 0.6 0.4";
const GUITAR: &str = "tuner\nwah 0.5 0.8\noctave 0.5\nover 0.4 0.5\nhard 0.5 0.5\nfuzz 0.5 0.5\namp 2 0.5 0.5 0.5 0.5\ncab 2 0.4\nboost 0.5\nspring 0.5 0.4\nphaser 0.5 0.6\nflanger 0.3 0.5\ntrem 5 0.6";

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 40) as f32 / (1u64 << 24) as f32
    }
}
fn sine(hz: f32, level: f32, seconds: f32) -> Vec<f32> {
    (0..(seconds * RATE) as usize).map(|i| level * (2.0 * PI * hz * i as f32 / RATE).sin()).collect()
}
/// Something like a sung vowel: pulses through two resonances.
fn voice(hz: impl Fn(f32) -> f32, level: f32, seconds: f32) -> Vec<f32> {
    let (mut a, mut b) = (Biquad::new(Shape::Band, 600.0, 4.0, RATE), Biquad::new(Shape::Band, 1500.0, 6.0, RATE));
    let (mut phase, mut out) = (0.0f32, vec![]);
    for i in 0..(seconds * RATE) as usize {
        phase += hz(i as f32 / RATE) / RATE;
        let x = if phase >= 1.0 { 12.0 } else { -0.05 };
        phase = phase.fract();
        out.push(a.run(x) + b.run(x) * 0.5);
    }
    let top = out.iter().fold(0f32, |m, v| m.max(v.abs()));
    out.iter().map(|v| v / top * level).collect()
}
fn run(settings: &str, x: &[f32]) -> Vec<f32> {
    let mut c = Chain::new(settings, RATE, false);
    x.iter().map(|v| c.run(*v, 0.0)).collect()
}
fn rms(x: &[f32]) -> f32 {
    (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt()
}
fn tail(x: &[f32]) -> &[f32] {
    &x[x.len() / 2..]
}
fn pitch_of(x: &[f32]) -> f32 {
    let mut d = Detector::new(RATE);
    let mut found = vec![];
    for (i, v) in x.iter().enumerate() {
        d.run(*v);
        if i > x.len() / 2 && i % 480 == 0 && d.voiced {
            found.push(RATE / d.period);
        }
    }
    found.sort_by(f32::total_cmp);
    assert!(found.len() > 20, "no pitch found");
    found[found.len() / 2]
}
fn cents(a: f32, b: f32) -> f32 {
    1200.0 * (a / b).log2()
}
#[track_caller]
fn near(a: f32, b: f32, by: f32) {
    assert!((a - b).abs() <= by, "{a} is not within {by} of {b}");
}

#[test]
fn nothing_on_only_delays_a_moment() {
    let x = voice(|_| 140.0, 0.5, 0.5);
    let y = run("", &x);
    let d = (0.0015 * RATE) as usize + 1;
    for i in 0..x.len() - d {
        near(y[i + d], x[i], 1e-5);
    }
}

#[test]
fn the_limiter_never_lets_a_peak_through() {
    let mut r = Rng(7);
    let x: Vec<f32> = (0..96000).map(|i| (r.next() - 0.5) * if i % 5000 < 300 { 12.0 } else { 0.4 }).collect();
    assert!(run("", &x).iter().all(|v| v.abs() <= CEILING));
    // A steady loud tone is turned down, not clipped: the ceiling is met by gain alone.
    near(db(rms(tail(&run("", &sine(200.0, 2.0, 1.0))))), db(CEILING) - 3.0, 0.3);
}

#[test]
fn the_gate_mutes_pauses_and_keeps_speech() {
    let (loud, quiet) = (sine(300.0, 0.2, 0.6), sine(300.0, 0.002, 1.0));
    let y = run("gate -45", &[loud.clone(), quiet, loud.clone()].concat());
    near(rms(&y[10000..loud.len()]), 0.2 / 2f32.sqrt(), 0.003);
    assert!(db(rms(&y[loud.len() + 38000..loud.len() + 47000])) < -90.0);
    // It opens again within a few milliseconds.
    let again = &y[loud.len() + 48000..];
    assert!(rms(&again[480..960]) > 0.12);
}

#[test]
fn eq_bands() {
    let gain = |s: &str, hz: f32| db(rms(tail(&run(s, &sine(hz, 0.05, 0.6)))) / rms(tail(&sine(hz, 0.05, 0.6))));
    near(gain("eq 0 1 180 6 0.707 0 1000 0 0.6 2 5000 0 0.707", 50.0), 6.0, 0.5);
    near(gain("eq 0 1 180 6 0.707 0 1000 0 0.6 2 5000 0 0.707", 4000.0), 0.0, 0.1);
    near(gain("eq 0 1 180 0 0.707 0 1000 -6 0.6 2 5000 0 0.707", 1000.0), -6.0, 0.2);
    near(gain("eq 0 1 180 0 0.707 0 1000 0 0.6 2 5000 6 0.707", 14000.0), 6.0, 0.5);
    near(gain("eq 0 1 180 0 0.707 0 1000 0 0.6 2 5000 6 0.707", 200.0), 0.0, 0.1);
    near(gain("eq 100 1 180 0 0.707 0 1000 0 0.6 2 5000 0 0.707", 100.0), -3.0, 0.2);
    near(gain("eq 0 0 1000 6 3", 1000.0), 6.0, 0.1);
    near(gain("eq 0 0 1000 6 3", 1200.0), 2.716, 0.15); // as ui/eq.js draws it
    near(gain("eq 0 0 300 2 1 0 8000 -9 4", 8000.0), -9.0, 0.2);
    near(gain("eq 0 3 100 0 0.707", 100.0), -3.0, 0.1);
    assert!(gain("eq 0 3 100 0 0.707", 30.0) < -18.0 && gain("eq 0 4 3000 0 0.707", 12000.0) < -23.0);
    near(gain("eq 0 4 9000 0 2", 12000.0), -3.216, 0.05); // as ui/mic.js draws it
    near(gain("eq 0 0 x 6 1 0 1000 6", 1000.0), 0.0, 0.1); // broken and unfinished bands are left out
    assert!(gain("eq 100 1 180 0 0.707 0 1000 0 0.6 2 5000 0 0.707", 30.0) < -18.0);
}

#[test]
fn the_compressor_follows_its_curve() {
    let level = |x: f32| db(rms(tail(&run("comp -30 4 0", &sine(500.0, gain(x), 1.5))))) + 3.01;
    near(level(-45.0), -45.0, 0.2);
    near(level(-10.0), -25.0, 1.0); // 20 dB over comes out as 5
    near(level(-20.0), -27.5, 1.0);
}

#[test]
fn the_de_esser_only_touches_s() {
    let mut r = Rng(3);
    let mut cut = [Biquad::new(Shape::LowCut, 6000.0, 0.7, RATE), Biquad::new(Shape::LowCut, 6000.0, 0.7, RATE)];
    let s: Vec<f32> = (0..24000).map(|_| cut.iter_mut().fold(r.next() - 0.5, |x, b| b.run(x)) * 0.6).collect();
    let v = voice(|_| 150.0, 0.3, 0.5);
    let change = |x: &[f32]| db(rms(tail(&run("deess 0.6", x))) / rms(tail(x)));
    assert!(change(&s) < -5.0, "s changed by {}", change(&s));
    near(change(&v), 0.0, 0.3);
}

#[test]
fn a_changed_pitch_is_right_and_clean() {
    for hz in [95.0, 140.0, 220.0, 330.0] {
        let x = voice(|_| hz, 0.4, 1.2);
        for semis in [-12.0, -5.0, -1.0, 2.0, 7.0, 12.0] {
            let y = run(&format!("pitch {semis}"), &x);
            let want = hz * 2f32.powf(semis / 12.0);
            if want > 70.0 && want < 650.0 {
                near(cents(pitch_of(&y), want), 0.0, 12.0);
            }
            near(db(rms(tail(&y)) / rms(tail(&x))), 0.0, 1.5);
        }
    }
}

#[test]
fn autotune_pulls_to_the_scale() {
    let tuned = |hz: f32, s: &str| pitch_of(&run(s, &voice(|_| hz, 0.4, 1.2)));
    near(cents(tuned(226.0, "tune 1 0"), 220.0), 0.0, 8.0);
    near(cents(tuned(226.0, "tune 0 0"), 226.0), 0.0, 4.0);
    // C sharp is not in C major. A little above it, the nearest note is D.
    near(cents(tuned(141.0, "tune 1 1"), 146.83), 0.0, 8.0);
    near(cents(tuned(141.0, "tune 1 0"), 138.59), 0.0, 8.0);
    // A minor has the notes of C major.
    near(cents(tuned(141.0, "tune 1 22"), 146.83), 0.0, 8.0);
    // A wavering voice comes out steady.
    let y = run("tune 1 0", &voice(|t| 220.0 * 2f32.powf(0.3 * (2.0 * PI * 5.0 * t).sin() / 12.0), 0.4, 1.5));
    near(cents(pitch_of(&y), 220.0), 0.0, 8.0);
}

#[test]
fn the_delay_repeats_in_time() {
    let mut x = vec![0.0; 72000];
    x[100] = 0.5;
    let y = run("delay 250 0.5 1", &x);
    let start = 100 + (0.0015 * RATE) as usize + 1;
    let peak = |from: usize| (from - 400..from + 400).max_by(|a, b| y[*a].abs().total_cmp(&y[*b].abs())).unwrap();
    let (one, two) = (peak(start + 12000), peak(start + 24000));
    near(one as f32, start as f32 + 12000.0, 8.0);
    near(two as f32, start as f32 + 24000.0, 16.0);
    assert!(y[two].abs() < y[one].abs() * 0.6);
}

#[test]
fn echoes_and_rooms_die_away() {
    for s in ["delay 100 0.92 1", "reverb 1 1", "robot 100 1", "chorus 1"] {
        let mut x = voice(|_| 150.0, 0.4, 1.0);
        x.extend(vec![0.0; 12 * 48000]);
        let y = run(s, &x);
        assert!(db(rms(&y[y.len() - 4800..])) < -50.0, "{s}: {}", db(rms(&y[y.len() - 4800..])));
    }
}

#[test]
fn levels_stay_sensible() {
    let x = voice(|t| 130.0 + 20.0 * t, 0.25, 3.0);
    for s in ["tune 1 0", "warm 0.2", "warm 0.5", "warm 1", "robot 110 1", "chorus 0.5", "chorus 1", "delay 300 0.3 0.3", "reverb 0.5 0.3", "reverb 1 1", "deess 1"] {
        let change = db(rms(&run(s, &x)) / rms(&x));
        println!("{s}: {change:+.1} dB");
        assert!((-7.0..10.0).contains(&change), "{s}: {change}");
    }
}

#[test]
fn survives_anything() {
    let mut r = Rng(11);
    let names = ["gate", "eq", "deess", "comp", "warm", "multi", "dist", "vol", "tune", "pitch", "robot", "chorus", "delay", "reverb", "input", "what", "", "tuner", "wah", "octave", "over", "hard", "fuzz", "amp", "cab", "trem", "phaser", "flanger", "boost", "spring", "mute"];
    let odd = ["nan", "inf", "-inf", "1e30", "-1e30", "", "x", "0", "1", "-1", "100", "0.5", "-20", "12", "24"];
    for round in 0..250 {
        let rate = [8000.0, 16000.0, 44100.0, 48000.0, 96000.0, 192000.0, f32::NAN, 0.0][round % 8];
        let mut s = String::new();
        for _ in 0..(r.next() * 14.0) as usize {
            s += names[(r.next() * names.len() as f32) as usize];
            for _ in 0..(r.next() * 5.0) as usize {
                s += " ";
                s += odd[(r.next() * odd.len() as f32) as usize];
            }
            s += "\n";
        }
        let mut c = Chain::new(&s, rate, round % 3 == 0);
        for i in 0..6000 {
            let x = match i % 1500 {
                0 => f32::NAN,
                1 => f32::INFINITY,
                2 => -1e30,
                3..=400 => 0.0,
                401..=600 => 1e-40,
                _ => (r.next() - 0.5) * 4.0,
            };
            let y = c.run(x, -x);
            assert!(y.is_finite() && y.abs() <= CEILING, "{y} at {i} from {rate} {s:?}");
        }
    }
}

#[test]
fn how_late_and_how_heavy() {
    // Late: where the voice fits its own past best.
    let mut r = Rng(5);
    let x: Vec<f32> = voice(|t| 120.0 + 60.0 * (3.0 * t).sin(), 0.3, 1.0).iter().map(|v| v + (r.next() - 0.5) * 0.02).collect();
    for s in ["", "gate -50", "eq 80 1 180 3 0.707 0 1000 0 0.6 2 5000 3 0.707", "comp -24 4 6", "deess 0.5", "warm 0.4", "tune 1 0", "pitch 0", "pitch 1", ALL] {
        let y = run(s, &x);
        let fit = |d: usize| (24000..40000).map(|i| y[i] * x[i - d]).sum::<f32>();
        let late = (0..2400).max_by(|a, b| fit(*a).total_cmp(&fit(*b))).unwrap();
        println!("late {:5.1} ms  {}", late as f32 / 48.0, s.replace('\n', ", "));
    }
    let x = voice(|_| 130.0, 0.3, 10.0);
    for s in ALL.lines().chain([ALL]).chain(GUITAR.lines()).chain([GUITAR]) {
        let t = std::time::Instant::now();
        std::hint::black_box(run(s, &x));
        println!("load {:5.2}% of one core  {}", t.elapsed().as_secs_f32() * 10.0, s.replace('\n', ", "));
    }
}

#[test]
fn each_input_has_its_own_effects() {
    let (a, b) = (sine(200.0, 0.2, 0.5), sine(3000.0, 0.2, 0.5));
    let both = |settings: &str, stereo| {
        let mut c = Chain::new(settings, RATE, stereo);
        let out: Vec<f32> = a.iter().zip(&b).map(|(l, r)| c.run(*l, *r)).collect();
        (out, c.tops)
    };
    let alone = |settings: &str, x: &[f32]| run(settings, x);
    let (out, tops) = both("input 1\ngate -50\ncomp -30 4 6\ninput 2\ncomp -40 8 0", true);
    let (one, two) = (alone("gate -50\ncomp -30 4 6", &a), alone("comp -40 8 0", &b));
    for i in 0..out.len() - 2000 {
        // The limiter looks ahead, so everything is late by the same amount as when alone.
        near(out[i], one[i] + two[i], 0.002);
    }
    assert!(tops.stages[1][0] > 0.15 && tops.stages[16][0] > 0.15 && tops.stages[2] == [0.0; 2] && tops.stages[17] == [0.0; 2]);
    // An input without effects goes through as it is.
    near(rms(tail(&both("input 1\ninput 2\ngate -50", true).0)), 0.2, 0.01);
    // A microphone with one channel has no second voice, and more lists are not read.
    assert_eq!(both("input 1\nwarm 0.5\ninput 2\nrobot 110 1", false).0, alone("warm 0.5", &a));
    assert_eq!(both("input 1\ninput 2\ninput 1\nrobot 110 1", true).0, both("input 1\ninput 2", true).0);
}

#[test]
fn it_tells_how_late_it_is() {
    let x = voice(|_| 140.0, 0.3, 1.0);
    let late = |settings: &str| {
        let mut c = Chain::new(settings, RATE, true);
        let all: Vec<f32> = x.iter().map(|v| (c.run(*v, *v), c.late()[0]).1).collect();
        all[24000..].iter().sum::<f32>() / 24000.0
    };
    near(late(""), 1.52, 0.02);
    near(late("gate -50\neq 80 1 180 3 0.707 0 1000 0 0.6 2 5000 3 0.707\ncomp -24 4 6\ndelay 300 0.5 0.4\nreverb 0.6 0.4"), 1.52, 0.02);
    // As measured in `how_late_and_how_heavy`: the voice fits its own past best there.
    assert!((6.0..14.0).contains(&late("tune 1 0")) && (6.0..14.0).contains(&late("pitch -3")), "{} {}", late("tune 1 0"), late("pitch -3"));
    near(late("input 1\npitch 0\ninput 2\ngate -50"), late("pitch 0"), 0.1);
    near(late("input 1\ngate -50\ninput 2\npitch 0"), 1.52, 0.02); // each voice has its own
}

#[test]
fn the_ready_made_voices_work() {
    // PRESETS of ui/mic.js, as it hands them over.
    for s in [
        "gate -52\neq 0 3 80 0 0.71 0 300 -2 1 2 8000 2 0.71\ndeess 0.4\ncomp -26 3 5",
        "gate -50\neq 0 3 70 0 0.71 1 120 4 0.71 0 350 -3 1 0 4000 3 1 2 10000 2 0.71\ndeess 0.5\ncomp -30 4 7\nwarm 0.25",
        "gate -60\neq 0 3 90 0 0.71 0 300 -2.5 1 0 3500 2 1 2 10000 4.5 0.71\ndeess 0.3\ncomp -26 3 9\nwarm 0.15\ndelay 320 0.2 0.1\nreverb 0.6 0.16",
        "gate -50\neq 0 3 400 0 0.71 3 400 0 0.71 0 1600 5 1 4 3200 0 0.71 4 3200 0 0.71\ncomp -32 8 8\nwarm 0.7",
        "gate -50\neq 0 3 100 0 0.71\ncomp -28 4 6\nrobot 110 0.9\nchorus 0.25",
        "gate -50\npitch -4\neq 0 3 60 0 0.71 1 150 3 0.71\ncomp -26 3 5",
    ] {
        for level in [0.05, 0.2, 0.7] {
            let out = run(s, &voice(|t| 130.0 + 20.0 * (3.0 * t).sin(), level, 1.5));
            let (loud, top) = (rms(tail(&out)), out.iter().fold(0f32, |m, v| m.max(v.abs())));
            println!("{level}: {loud:.3} {top:.3} {}", s.replace('\n', ", "));
            assert!(out.iter().all(|v| v.is_finite()) && top <= 1.0 && loud > 0.01 && loud < 0.5);
        }
        assert!(rms(tail(&run(s, &vec![0.0; 48000]))) < 1e-4);
    }
}

#[test]
fn multiband_volume_and_distortion() {
    let loud = |s: &str, hz: f32, level: f32| db(rms(tail(&run(s, &sine(hz, level, 1.0)))) / rms(tail(&sine(hz, level, 1.0))));
    for hz in [60.0, 150.0, 200.0, 300.0, 1000.0, 2500.0, 3000.0, 4000.0, 9000.0] {
        near(loud("multi 0 0 0 0", hz, 0.1), 0.0, 0.1); // the bands add up again
    }
    near(loud("multi 0 0 0 6", 1000.0, 0.1), 6.0, 0.1);
    // Each turns its own part down and leaves the others.
    for (s, hz) in [("multi 1 0 0 0", 80.0), ("multi 0 1 0 0", 800.0), ("multi 0 0 1 0", 8000.0)] {
        for other in [80.0, 800.0, 8000.0] {
            let change = loud(s, other, 0.3);
            assert!(if other == hz { change < -8.0 } else { change.abs() < 0.5 }, "{s} at {other}: {change}");
        }
    }
    near(loud("vol -12", 500.0, 0.2), -12.0, 0.1);
    near(loud("vol 6", 500.0, 0.2), 6.0, 0.1);
    near(loud("vol", 500.0, 0.2), 0.0, 0.1);
    let x = voice(|t| 130.0 + 20.0 * (3.0 * t).sin(), 0.3, 1.5);
    for kind in 0..3 {
        near(db(rms(tail(&run(&format!("dist {kind} 0"), &x))) / rms(tail(&x))), 0.0, 0.1); // nothing at 0
        for amount in [0.3, 0.6, 1.0] {
            let y = run(&format!("dist {kind} {amount}"), &x);
            let change = db(rms(tail(&y)) / rms(tail(&x)));
            println!("dist {kind} {amount}: {change:.1} dB");
            assert!(change.abs() < 9.0, "dist {kind} {amount}: {change}");
        }
    }
    assert!(loud("dist 0 1", 100.0, 0.2) < -15.0 && loud("dist 0 1", 1000.0, 0.2) > -8.0);
}

/// A plucked string (Karplus and Strong), one note after another.
fn guitar(notes: &[f32], level: f32, seconds: f32) -> Vec<f32> {
    let (mut r, mut out) = (Rng(9), vec![]);
    for hz in notes {
        let period = RATE / hz - 0.5; // the average of two samples is half a sample late
        let n = period.floor() as usize;
        let (mut line, mut at, part) = ((0..n + 2).map(|_| r.next() - 0.5).collect::<Vec<_>>(), 0, period.fract());
        let len = line.len();
        let mut last = 0.0;
        for _ in 0..(seconds * RATE) as usize {
            let read = |d: usize| line[(at + len - d) % len];
            let y = read(n) * (1.0 - part) + read(n + 1) * part;
            line[at] = 0.998 * (y + last) / 2.0;
            last = y;
            at = (at + 1) % len;
            out.push(y);
        }
    }
    let mean = out.iter().sum::<f32>() / out.len() as f32;
    let top = out.iter().fold(0f32, |m, v| m.max((v - mean).abs()));
    out.iter().map(|v| (v - mean) / top * level).collect()
}
const E: f32 = 82.41;

#[test]
fn the_guitar_effects_are_about_as_loud_as_the_guitar() {
    let mut wrong = vec![];
    for level in [0.08, 0.25, 0.7] {
        let x = guitar(&[E, 110.0, 196.0, 329.6], level, 0.6);
        let mut all: Vec<String> = ["over", "hard", "fuzz"].iter().flat_map(|k| ["0 0.5", "0.5 0", "0.5 0.5", "0.5 1", "1 0.5"].map(|v| format!("{k} {v}"))).collect();
        all.extend((0..3).flat_map(|k| [0.0, 0.5, 1.0].map(|d| format!("amp {k} {d} 0.5 0.5 0.5"))));
        all.extend(["cab 0", "cab 1", "cab 2", "cab 0 0", "cab 0 1", "cab 1 0", "cab 1 1", "cab 2 0", "cab 2 1", "spring 0 0.3", "spring 0.5 0.3", "spring 1 0.3", "wah 0 1", "wah 0.5 1", "wah 1 1", "octave 1", "trem 5 1", "phaser 0.5 1", "flanger 0.3 1"].map(String::from));
        for s in all {
            let y = run(&s, &x);
            let change = db(rms(&y) / rms(&x));
            println!("{level} {s}: {change:+.1} dB, mean {:.4}", y.iter().sum::<f32>() / y.len() as f32);
            // Clipping evens the levels out: soft playing gets louder, hard playing softer.
            let near = if s.starts_with("cab") || s.starts_with("spring") || s.starts_with("trem") || s.starts_with("ph") || s.starts_with("fl") || s.starts_with("oct") { -8.0..4.0 } else { -12.0..17.0 };
            if !near.contains(&change) || y.iter().sum::<f32>().abs() / y.len() as f32 > 0.01 { wrong.push(format!("{level} {s}: {change:.1}")); }
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");
}

#[test]
fn more_drive_is_more_distortion_and_a_cabinet_takes_the_fizz() {
    // What is left of a sine after taking the sine itself out.
    let extra = |s: &str| {
        let y = run(s, &sine(200.0, 0.2, 1.0));
        let y = tail(&y);
        let (mut a, mut b) = (0.0, 0.0);
        for (i, v) in y.iter().enumerate() {
            let p = 2.0 * PI * 200.0 * i as f32 / RATE;
            (a, b) = (a + v * p.sin(), b + v * p.cos());
        }
        let own = (a * a + b * b).sqrt() * 2f32.sqrt() / y.len() as f32;
        (rms(y).powi(2) - own.powi(2)).max(0.0).sqrt() / own
    };
    for s in ["over X 0.5", "hard X 0.5", "amp 0 X 0.5 0.5 0.5", "amp 1 X 0.5 0.5 0.5"] {
        let at = |d: &str| extra(&s.replace('X', d));
        println!("{s}: {:.2} {:.2} {:.2}", at("0"), at("0.5"), at("1"));
        assert!(at("0") < at("0.5") && at("0.5") < at("1"), "{s}");
    }
    assert!(extra("amp 0 0 0.5 0.5 0.5") < 0.05 && extra("amp 1 0.5 0.5 0.5 0.5") > 0.15 && extra("amp 2 0.5 0.5 0.5 0.5") > 0.25);
    let gain = |s: &str, hz: f32| db(rms(tail(&run(s, &sine(hz, 0.05, 0.6)))) / rms(tail(&sine(hz, 0.05, 0.6))));
    for k in 0..3 {
        assert!(gain(&format!("cab {k}"), 10000.0) < -18.0 && gain(&format!("cab {k}"), 40.0) < -8.0);
        near(gain(&format!("cab {k}"), 1000.0), 0.0, 3.0);
    }
    assert!(gain("amp 0 0 1 0.5 0.5", 80.0) > gain("amp 0 0 0 0.5 0.5", 80.0) + 15.0);
    assert!(gain("amp 0 0 0.5 0.5 1", 6000.0) > gain("amp 0 0 0.5 0.5 0", 6000.0) + 15.0);
    // Folded back sounds would be between the harmonics: a high note through the most drive stays clean of them.
    let y = run("amp 2 1 0.5 0.5 0.5\ncab 1", &sine(1661.0, 0.3, 1.0));
    let mut low = [Biquad::new(Shape::HighCut, 900.0, 0.707, RATE), Biquad::new(Shape::HighCut, 900.0, 0.707, RATE), Biquad::new(Shape::HighCut, 900.0, 0.707, RATE)];
    let under: Vec<f32> = y.iter().map(|v| low.iter_mut().fold(*v, |x, b| b.run(x))).collect();
    println!("under the note: {:.1} dB", db(rms(tail(&under)) / rms(tail(&y))));
    assert!(db(rms(tail(&under)) / rms(tail(&y))) < -14.0);
}

#[test]
fn the_tuner_hears_every_string() {
    let note = |x: &[f32]| {
        let mut c = Chain::new("tuner", RATE, false);
        let mut heard = vec![];
        for (i, v) in x.iter().enumerate() {
            c.run(*v, 0.0);
            if i > 9600 && i % 480 == 0 { heard.push(c.notes()[0]); }
        }
        heard.sort_by(f32::total_cmp);
        heard[heard.len() / 2]
    };
    let check = |hz: f32| {
        for off in [-190.0, -100.0, -30.0, 0.0, 12.0, 100.0] {
            let want = hz * 2f32.powf(off / 1200.0);
            let wave: Vec<f32> = (0..48000).map(|i| (1..6).map(|k| (2.0 * PI * want * k as f32 * i as f32 / RATE).sin() / k as f32).sum::<f32>() * 0.1).collect();
            println!("{hz} {off:+}: wave {:+.1}, string {:+.1} cents", cents(note(&wave), want), cents(note(&guitar(&[want], 0.3, 1.0)), want));
            near(cents(note(&wave), want), 0.0, 2.0);
            near(cents(note(&guitar(&[want], 0.3, 1.0)), want), 0.0, 6.0);
        }
    };
    std::thread::scope(|s| {
        for hz in [65.41, 82.41, 110.0, 146.83, 196.0, 246.94, 293.66, 329.63, 440.0, 659.26] {
            s.spawn(move || check(hz));
        }
    });
    assert_eq!(note(&vec![0.0; 48000]), 0.0);
    let x = guitar(&[E], 0.3, 0.5);
    assert_eq!(run("tuner", &x), run("", &x)); // the sound stays as it is
    let mut c = Chain::new("input 1\ncomp\ninput 2\ntuner", RATE, true);
    let wave = sine(110.0, 0.3, 0.5);
    wave.iter().for_each(|v| { c.run(0.0, *v); });
    assert!(c.notes()[0] == 0.0 && cents(c.notes()[1], 110.0).abs() < 3.0);
}

#[test]
fn the_tuner_hears_quiet_strings_and_no_hum() {
    let notes = |x: &[f32]| {
        let mut c = Chain::new("tuner", RATE, false);
        x.iter().enumerate().filter_map(|(i, v)| { c.run(*v, 0.0); (i > 14400 && i % 480 == 0).then(|| c.notes()[0]) }).collect::<Vec<_>>()
    };
    for hz in [65.41, 82.41, 146.83, 246.94, 329.63, 659.26] {
        let heard = notes(&guitar(&[hz], 0.01, 1.2));
        let right = heard.iter().filter(|h| **h > 0.0 && cents(**h, hz).abs() < 6.0).count() as f32 / heard.len() as f32;
        println!("{hz} at -40 dB: {right:.2}");
        assert!(right > 0.9, "{hz}: {right}");
    }
    let hum = |mains: f32, parts: [f32; 3]| -> Vec<f32> {
        (0..96000).map(|i| (1..4).map(|k| 0.005 * parts[k - 1] * (2.0 * PI * mains * k as f32 * i as f32 / RATE).sin()).sum()).collect()
    };
    for mains in [50.0, 60.0] {
        for parts in [[1.0, 0.0, 0.5], [1.0, 0.3, 0.2], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]] {
            let heard = notes(&hum(mains, parts));
            assert!(heard[60..].iter().all(|h| *h == 0.0), "{mains} {parts:?}: {:?}", heard.last());
        }
    }
    // A thin string that dies away into the hum does not become a thick one.
    let x: Vec<f32> = guitar(&[329.63], 0.3, 2.0).iter().zip(hum(50.0, [1.0, 0.0, 0.5])).map(|(a, b)| a + b).collect();
    let heard = notes(&x);
    let wrong = heard.iter().filter(|h| **h > 0.0 && cents(**h, 329.63).abs() > 30.0).count();
    println!("into the hum: {wrong} of {} wrong", heard.len());
    assert!(wrong as f32 <= 0.05 * heard.len() as f32, "{wrong}");
}

#[test]
fn wah_octave_and_the_swaying_ones_move() {
    let x = sine(110.0, 0.3, 1.0);
    // The octave below is there, and only with the effect.
    let at = |y: &[f32], hz: f32| {
        let (a, b) = tail(y).iter().enumerate().fold((0.0, 0.0), |(a, b), (i, v)| (a + v * (2.0 * PI * hz * i as f32 / RATE).sin(), b + v * (2.0 * PI * hz * i as f32 / RATE).cos()));
        2.0 * f32::hypot(a, b) / tail(y).len() as f32
    };
    let y = run("octave 1", &sine(165.0, 0.3, 1.0));
    println!("octave: {:.3} at 82.5, {:.3} at 165", at(&y, 82.5), at(&y, 165.0));
    assert!(at(&run("octave 0", &sine(165.0, 0.3, 1.0)), 82.5) < 0.005 && at(&y, 165.0) > 0.15);
    near(pitch_of(&y), 82.5, 1.0);
    let swing = |s: &str, x: &[f32]| {
        let y = run(s, x);
        let loud: Vec<f32> = tail(&y).chunks(480).filter(|c| c.len() == 480).map(rms).collect();
        db(loud.iter().fold(0f32, |m, v| m.max(*v)) / loud.iter().fold(9f32, |m, v| m.min(*v)).max(1e-4))
    };
    assert!(swing("trem 5 1", &x) > 15.0 && swing("trem 5 0", &x) < 1.0);
    let high = sine(900.0, 0.2, 4.0);
    assert!(swing("phaser 1 1", &high) > 6.0 && swing("flanger 1 1", &high) > 5.0);
    // Playing harder opens the wah.
    let bright = |level: f32| { let y = run("wah 0.5 1", &sine(1800.0, level, 0.5)); rms(tail(&y)) / level };
    assert!(bright(0.3) > bright(0.01) * 2.0, "{} {}", bright(0.3), bright(0.01));
    for s in ["octave 1", "phaser 0.5 1", "flanger 0.3 1", "spring 0 1", "wah 0.5 1", "hard 1 1", "amp 2 1 0.5 0.5 0.5"] {
        let mut x = guitar(&[E], 0.3, 0.5);
        x.extend(vec![0.0; 96000]);
        assert!(db(rms(&run(s, &x)[110000..])) < -70.0, "{s}");
    }
}

#[test]
fn the_ready_made_guitars_work() {
    // GUITARS of ui/mic.js, as it hands them over.
    for s in [
        "comp -26 3 8\namp 0 0.2 0.5 0.45 0.6\ncab 0 0.2\ntrem 4.5 0.2\nspring 0.45 0.22",
        "boost 0.45\nover 0.2 0.45\namp 0 0.35 0.5 0.6 0.45\ncab 1 0.35\nspring 0.35 0.12\nreverb 0.85 0.18",
        "boost 0.3\nover 0.25 0.5\namp 1 0.25 0.5 0.6 0.5\ncab 1 0.3\nspring 0.45 0.2",
        "gate -70\nboost 0.2\namp 1 0.6 0.5 0.6 0.55\ncab 2 0.3\ndelay 370 0.2 0.1\nreverb 0.5 0.1",
        "gate -65\nover 0.1 0.7\namp 2 0.6 0.6 0.35 0.6\ncab 2 0.25",
        "comp -28 3 9\namp 0 0.2 0.45 0.45 0.6\ncab 1 0.3\nchorus 0.25\ndelay 450 0.55 0.4\nreverb 0.9 0.45",
    ] {
        for level in [0.08, 0.25, 0.7] {
            let out = run(s, &guitar(&[E, 110.0, 196.0, 329.6], level, 0.6));
            let (loud, top) = (rms(tail(&out)), out.iter().fold(0f32, |m, v| m.max(v.abs())));
            println!("preset {level}: {:.1} dB, top {top:.2} {}", db(loud), s.replace('\n', ", "));
            assert!(out.iter().all(|v| v.is_finite()) && top <= 1.0 && loud > 0.012 && loud < 0.45);
        }
        assert!(rms(tail(&run(s, &vec![0.0; 48000]))) < 1e-4);
    }
}

#[test]
fn two_sockets_with_a_level_and_a_mute_each() {
    let (a, b) = (sine(200.0, 0.2, 0.4), sine(900.0, 0.1, 0.4));
    let both = |s: &str| {
        let mut c = Chain::new(s, RATE, true);
        let y: Vec<f32> = a.iter().zip(&b).map(|(a, b)| c.run(*a, *b)).collect();
        (y, c.tops.ends)
    };
    let alone = both("input 2 0.5").0;
    near(db(rms(tail(&alone)) / rms(tail(&b))), -6.02, 0.05);
    // One microphone in one socket sounds the same as when both were mixed.
    let voice = "gate -50\neq 0 3 90 0 0.71\ncomp -36 1.5 0\ndelay 80 0.29 0.23\nreverb 0.85 0.35";
    let quiet = vec![0.0; b.len()];
    let go = |s: String| { let mut c = Chain::new(&s, RATE, true); quiet.iter().zip(&b).map(|(l, r)| c.run(*l, *r)).collect::<Vec<_>>() };
    assert_eq!(go(format!("input 3\n{voice}")), go(format!("input 2 0.5\n{voice}")));
    let (y, ends) = both("input 2\nmute\ninput 1\nboost 0");
    assert!(ends[0] == [0.1, 0.0] || (ends[0][0] - 0.1).abs() < 0.001 && ends[0][1] == 0.0, "{ends:?}");
    assert!((ends[1][0] - 0.2).abs() < 0.001 && ends[1][1] > 0.1);
    let only = both("input 1\nboost 0").0;
    assert!(y.iter().zip(&only).all(|(a, b)| (a - b).abs() < 1e-6));
    let (y, ends) = both("input 2\nmute\ninput 1\ntuner\nmute");
    assert!(y.iter().all(|v| *v == 0.0) && ends[1][0] > 0.19);
    let mut c = Chain::new("input 2\nmute\ninput 1\ntuner\nmute", RATE, true);
    sine(110.0, 0.2, 0.5).iter().for_each(|v| { c.run(*v, 0.0); });
    assert!(cents(c.notes()[1], 110.0).abs() < 3.0); // the tuner hears what nobody else does
}

#[test]
fn boost_microphone_place_and_spring() {
    let level = |s: &str, hz: f32| { let x = sine(hz, 0.02, 0.5); db(rms(tail(&run(s, &x))) / rms(tail(&x))) };
    println!("boost {:.1} {:.1} {:.1}", level("boost 0", 500.0), level("boost 0.5", 500.0), level("boost 1", 500.0));
    near(level("boost 1", 500.0) - level("boost 0", 500.0), 14.0, 0.5);
    for k in 0..3 {
        let at = |edge: f32, hz: f32| level(&format!("cab {k} {edge}"), hz);
        println!("cab {k}: {}", [60., 100., 200., 400., 800., 1600., 2500., 3500., 5000., 7000., 10000.].map(|hz| format!("{:.0}/{:.0}/{:.0}", at(0.0, hz), at(0.3, hz), at(1.0, hz))).join("  "));
        assert!(at(0.0, 3500.0) - at(1.0, 3500.0) > 8.0 && (at(0.0, 300.0) - at(1.0, 300.0)).abs() < 6.0);
        assert!(at(0.0, 10000.0) < -14.0);
    }
    // The spring: how long it rings, and that its highs come later than its lows.
    let mut hit = vec![0.0; 48000 * 5];
    hit[4800] = 0.5;
    let ring = |s: &str| {
        let y = run(s, &hit);
        let loud: Vec<f32> = y[4800 + 480..].chunks(2400).map(rms).collect();
        let top = loud[0].max(loud[1]);
        loud.iter().position(|v| *v < top * 0.001).unwrap_or(loud.len()) as f32 * 0.05
    };
    println!("spring rings {:.2} {:.2} {:.2} s", ring("spring 0 1"), ring("spring 0.5 1"), ring("spring 1 1"));
    assert!(ring("spring 0 1") > 0.5 && ring("spring 0 1") < ring("spring 0.5 1") && ring("spring 0.5 1") < ring("spring 1 1"));
    let y = run("spring 0.5 1", &hit);
    let arrives = |hz: f32| {
        let mut f = [Biquad::new(Shape::LowCut, hz * 0.8, 1.0, RATE), Biquad::new(Shape::HighCut, hz * 1.25, 1.0, RATE)];
        let z: Vec<f32> = y[4800 + 100..4800 + 1500].iter().map(|v| f.iter_mut().fold(*v, |x, f| f.run(x)).abs()).collect();
        let (sum, at) = z.iter().enumerate().fold((0.0, 0.0), |(s, a), (i, v)| (s + v * v, a + v * v * i as f32));
        at / sum / 48.0
    };
    println!("arrives after {:.1} ms at 500 Hz, {:.1} ms at 3 kHz", arrives(500.0), arrives(3000.0));
    assert!(arrives(3000.0) > arrives(500.0) + 1.0);
}

/// Another chain every 20 ms, as while a knob is turned, each going on from the one before.
fn turned(settings: impl Fn(f32) -> String, x: &[f32]) -> Vec<f32> {
    let mut c = Chain::new(&settings(0.0), RATE, false);
    x.iter().enumerate().map(|(i, v)| {
        if i > 0 && i % 960 == 0 {
            let mut new = Chain::new(&settings(i as f32 / x.len() as f32), RATE, false);
            new.keep(&c);
            c = new;
        }
        c.run(*v, 0.0)
    }).collect()
}

#[test]
fn every_effect_goes_on_while_a_knob_is_turned() {
    let x = voice(|t| 130.0 + 20.0 * (3.0 * t).sin(), 0.5, 1.5);
    let single = ALL.lines().chain(GUITAR.lines()).chain(["dist 0 0.6", "dist 2 0.6", "tune 0.8 3", "amp 0 0.3 0.5 0.5 0.5", "vol 12"]).map(String::from);
    for s in single.chain([ALL.into(), GUITAR.into(), "comp -30 4 6\nreverb 0.6 0.4\ncomp -10 2 0".into()]) {
        // With the knob back where it was nothing may differ from a sound that was never touched.
        let (steady, kept) = (run(&s, &x), turned(|_| s.clone(), &x));
        let off = steady.iter().zip(&kept).fold(0f32, |m, (a, b)| m.max((a - b).abs()));
        assert!(off < 1e-3, "{s}: {off}");
    }
}

#[test]
fn turning_the_reverb_is_heard_at_once() {
    let mut x = voice(|_| 150.0, 0.5, 2.0);
    x.iter_mut().skip(72000).for_each(|v| *v = 0.0); // the voice stops while the knob goes on turning
    let echo = |y: &[f32]| rms(&y[76800..86400]);
    let s = |wet: f32| format!("reverb 0.6 {wet:.3}");
    let (low, high) = (echo(&run(&s(0.1), &x)), echo(&run(&s(0.5), &x)));
    let up = echo(&turned(|t| s(0.1 + 0.4 * t), &x)); // at 0.42 to 0.46 there
    println!("echo at 0.1 {low:.5}, at 0.5 {high:.5}, turned up {up:.5}");
    assert!(up > high * 0.75 && up < high && low < high * 0.25);
    // Other lengths of delay keep the echoes too, and an effect that is added leaves the others alone.
    assert!(echo(&turned(|t| format!("delay {} 0.6 0.4", 300 + (100.0 * t) as i32), &x)) > 0.3 * echo(&run("delay 350 0.6 0.4", &x)));
    let added = turned(|t| if t < 0.7 { s(0.5) } else { format!("eq 0 0 9000 1 1\n{}", s(0.5)) }, &x);
    assert!(echo(&added) > 0.8 * high);
    for (i, k) in ["comp -30 K 6", "warm 0.K", "eq 0 0 900 K 1", "amp 1 0.K 0.5 0.5 0.5", "gate -5K", "chorus 0.K"].iter().enumerate() {
        let y = turned(|t| k.replace('K', &(1 + (8.0 * t) as i32).to_string()), &x);
        assert!(y.iter().all(|v| v.is_finite() && v.abs() <= CEILING), "{i}");
    }
}

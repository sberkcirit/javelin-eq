use javelin_mic::{chain::Chain, dsp::*, pitch::Detector};
use std::f32::consts::PI;

const RATE: f32 = 48000.0;
const ALL: &str = "gate -50\ntune 1 0\npitch -3\neq 80 1 180 3 0.707 0 1000 -2 0.6 2 5000 4 0.707\ndeess 0.6\ncomp -24 4 6\nwarm 0.5\nrobot 110 0.4\nchorus 0.5\ndelay 300 0.5 0.4\nreverb 0.6 0.4";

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
    let names = ["gate", "eq", "deess", "comp", "warm", "tune", "pitch", "robot", "chorus", "delay", "reverb", "input", "what", ""];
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
    for s in ALL.lines().chain([ALL]) {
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
        let all: Vec<f32> = x.iter().map(|v| (c.run(*v, *v), c.late()).1).collect();
        all[24000..].iter().sum::<f32>() / 24000.0
    };
    near(late(""), 1.52, 0.02);
    near(late("gate -50\neq 80 1 180 3 0.707 0 1000 0 0.6 2 5000 3 0.707\ncomp -24 4 6\ndelay 300 0.5 0.4\nreverb 0.6 0.4"), 1.52, 0.02);
    // As measured in `how_late_and_how_heavy`: the voice fits its own past best there.
    assert!((6.0..14.0).contains(&late("tune 1 0")) && (6.0..14.0).contains(&late("pitch -3")), "{} {}", late("tune 1 0"), late("pitch -3"));
    near(late("input 1\npitch 0\ninput 2\ngate -50"), late("pitch 0"), 0.1);
}

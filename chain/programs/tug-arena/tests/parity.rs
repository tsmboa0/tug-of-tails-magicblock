//! Replays recorded real-price matches, scored by a reference TypeScript implementation of the rules,
//! through the on-chain referee. Same prices, same sigmas: the integer maths must reach the same results.
use serde::Deserialize;
use ::tug_arena::{step, Match, MATCH_SECONDS, PHASE_COUNTDOWN, PHASE_LIVE, REASON_KO, REASON_TIME, SLOTS, WIN_A, WIN_B, WIN_NONE};

#[derive(Deserialize)]
struct Recorded {
    id: String,
    #[serde(rename = "startAt")]
    start_at: i64,
    sigma: Vec<u32>,
    base: Vec<i64>,
    ticks: Vec<(i64, usize, i64)>,
    winner: String,
    reason: String,
}

#[test]
fn recorded_matches_reach_the_same_result() {
    let recs: Vec<Recorded> = serde_json::from_str(include_str!("fixtures/recorded.json")).unwrap();
    let mut diffs = vec![];
    let mut kos = 0;
    for r in &recs {
        let mut m: Match = bytemuck::Zeroable::zeroed();
        m.phase = PHASE_COUNTDOWN;
        m.winner = WIN_NONE;
        let s0 = r.start_at.div_euclid(1000);
        m.start_at = s0;
        m.sigma.copy_from_slice(&r.sigma);
        let mut latest: [i64; SLOTS] = r.base.clone().try_into().unwrap();
        step(&mut m, &latest.map(Some), s0, 0);
        assert_eq!(m.phase, PHASE_LIVE);
        for &(t, i, p) in &r.ticks {
            if m.phase != PHASE_LIVE {
                break;
            }
            latest[i] = p;
            step(&mut m, &latest.map(Some), t.div_euclid(1000), 0);
        }
        if m.phase == PHASE_LIVE {
            step(&mut m, &latest.map(Some), s0 + MATCH_SECONDS, 0);
        }
        let winner = match m.winner {
            WIN_A => "A",
            WIN_B => "B",
            _ => "draw",
        };
        let reason = match m.reason {
            REASON_KO => "ko",
            REASON_TIME => "time",
            _ => "?",
        };
        if reason == "ko" {
            kos += 1;
        }
        if winner != r.winner || reason != r.reason {
            diffs.push(format!("{}: recorded {}/{}, on-chain {}/{} (D {:.3})", r.id, r.winner, r.reason, winner, reason, m.d as f64 / 1e6));
        }
    }
    println!("{} recorded matches replayed, {} knockouts, {} differ", recs.len(), kos, diffs.len());
    assert!(diffs.is_empty(), "{}", diffs.join("\n"));
}

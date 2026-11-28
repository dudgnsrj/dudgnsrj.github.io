# 경기 기록 모드 JSON v1

The record page (`baseball/record/`) produces this JSON when a game ends. It is posted to the 야구 기록실 Discord thread as a
file attachment `game-<date>.json` with the message content `[BASEBALL-RECORD v1] <date> <away> <a>–<b> <home>`.
On the Mac mini, `~/omomeow/bin/baseball-ingest` converts it into a `games` entry of `baseball/data.js` using
`record/convert.js`, the same code the page's end screen uses for its summary.

```json
{
  "schema": "baseball-record",
  "version": 1,
  "meta": {
    "date": "2026-11-28",
    "venue": "208동 놀이터",
    "innings": 5,
    "top_player": "yunjae",
    "outs_per_half": { "yunjae": 4, "younghun": 3 },
    "walks_allowed": { "yunjae": true, "younghun": false },
    "app_version": "record-1.0.0",
    "uid": "2026-11-28-k3j9x0ab",
    "end_reason": "walkoff"
  },
  "plate_appearances": [
    { "inning": 1, "half": "top", "batter": "yunjae", "result": "안타",
      "runners_before": [], "runners_after": [1], "runs_scored": 0, "outs_after": 0 },
    { "inning": 1, "half": "top", "batter": "yunjae", "result": "땅볼",
      "runners_before": [1], "runners_after": [2], "runs_scored": 0, "outs_after": 1,
      "adjustments": ["1루→2루"] }
  ]
}
```

## meta

| field | type | meaning |
|---|---|---|
| `date` | `YYYY-MM-DD` | game date (KST) |
| `venue` | string | venue name; empty string = 미등록 (key omitted in data.js) |
| `innings` | int | last inning with a plate appearance |
| `top_player` | `yunjae` \| `younghun` | who bats in the top half (= away) |
| `outs_per_half` | `{yunjae, younghun}` int | outs that end a half when that player bats |
| `walks_allowed` | `{yunjae, younghun}` bool | whether 볼넷 is allowed when that player bats |
| `app_version` | string | recorder version |
| `uid` | string | unique per game; ingest skips a uid it has already processed |
| `end_reason` | `walkoff` \| `complete` \| `manual` | walk-off, decided after a half of the last inning, or 경기 종료 |

## plate_appearances[] (in game order)

| field | type | meaning |
|---|---|---|
| `inning` | int ≥ 1 | inning |
| `half` | `top` \| `bottom` | 초 / 말 |
| `batter` | player id | must match `top_player` for `top`, the other player for `bottom` |
| `result` | one of the 14 results below | button pressed |
| `runners_before` | int[] | occupied bases (1-3) before the play |
| `runners_after` | int[] | occupied bases after the play and its adjustments (left on base when the half ended) |
| `runs_scored` | int | runs on this play, adjustments included |
| `outs_after` | int | outs in the half after this play (the half ends when it reaches `outs_per_half[batter]`) |
| `adjustments` | string[]? | 주자·득점 조정 taps: `N루→M루`, `3루→홈`, `N루 주자 아웃`, `아웃 추가`, `득점 추가` |
| `walkoff` | true? | the play that ended the game by walk-off |

Results: 안타, 내야안타, 번트안타, 2루타, 3루타, 홈런, 볼넷, 몸에 맞는 공, 실책 출루, 삼진, 땅볼, 뜬공, 내야뜬공, 직선타.

## Recorder rules

- Hits advance every runner by the hit's bases (홈런 clears the bases). 볼넷 / 몸에 맞는 공 / 실책 출루 put the batter on
  first and push only forced runners. Outs do not move runners; use the adjustment strip.
- A half ends when outs reach the batter's `outs_per_half`.
- After 마지막 이닝 is tapped: if the home batter leads after the top half, the game ends (bottom shown as `X`); in the
  bottom half the game ends (walk-off) the moment the home batter goes ahead; if the away batter leads after the bottom
  half, the game ends; a tie continues to the next inning.

## Conversion rules (record/convert.js)

- AB = PA − 볼넷 − 몸에 맞는 공 (실책 출루 counts as AB). H counts 안타/내야안타/번트안타/2루타/3루타/홈런.
- RBI = `runs_scored`, except on 실책 출루 and on a 땅볼 with 2+ outs on the play (recorded as 병살).
- E (fielding team) = opponent's 실책 출루 count.
- ER: each 실책 출루 is restored as an out; runs scored after that restored count reaches the half's out limit, and
  runs on the error play itself, are unearned.
- IP = outs recorded while pitching, as `outs/3` in `X.Y` notation. Pitching hand is `R`.
- `runs` per inning, with `X` for a bottom half of the last inning that had no plate appearance.
- `plays` are joined with ` · `, `몸에 맞는 공` is written as `사구`, a walk-off play gets the prefix `끝내기 `, and
  plays that scored get `(away a–b home)`.

/**
 * ボイスの台本とファイルの置き場所。
 *
 * Build 10: 日本語も英語も、配信中 1.0.0 と同じ edge-tts の設定（tools/voices.json）で
 * 作り直した。キャラごとに声は1つ（ウサギロー=Nanami +30Hz/+12%、ポコ丸=Keita +8Hz/+8%）で、
 * 62本すべてが同じ声質。台本の正は tools/voices.json。
 *   - 日本語: assets/voices/ja/（1.0.0 の19本＋Build 8/9 の書き下ろし43本＝62本）
 *   - 英語（と日本語以外の言語）: assets/voices/en/（19本）
 *
 * 状況ごとに候補を複数持ち、鳴らすたびにランダムに1本選ぶ（直前と同じものは避ける）。
 */

export const VOICE_LANGS = ["ja", "en"];

/**
 * 共通の台本（英語と、日本語以外の言語）。
 * キャラ × 場面 → セリフの種類（同じ場面で順番に切り替える）
 */
export const VOICE_SETS = {
  usagiro: {
    start: ["start1", "start2"],
    tap: ["tap1", "tap2"],
    clear: ["clear1", "clear2"],
    fail: ["fail1", "fail2"],
  },
  pokomaru: {
    // 開始の挨拶（Build 4: ウサギローと1人ずつ掛け合うため、開始も喋る）
    start: ["taunt0"],
    taunt: ["taunt0", "taunt1", "taunt2", "taunt3"],
    panic: ["panic1", "panic2", "panic3"],
    caught: ["caught1", "caught2"],
    escape: ["escape1", "escape2"],
  },
};

/**
 * 日本語の台本（Build 10）。
 *
 * 1.0.0 の19本（start1-2 / tap1-2 / clear1-2 / fail1-2 / taunt0-3 / panic1-3 /
 * caught1-2 / escape1-2）と、Build 8/9 の書き下ろし43本（ウサギロー31・ポコ丸12）を
 * 同じ声質で作り直し、場面ごとの候補にまとめた。62本すべてがどこかの場面で鳴る。
 *   start  … ステージ開始のひと声
 *   tap    … 木槌で叩くとき
 *   hint   … ヒントを出したとき
 *   clear  … 捕まえた（勝利）
 *   fail   … 逃げられた（敗北）
 *   taunt  … 挑発（余裕があるとき）
 *   panic  … 追い詰められて焦ったとき
 *   caught … 捕まったとき
 *   escape … 逃げ切ったとき
 * キーの並びは tools/voices.json の situations と同じ（テストで照合している）。
 */
export const VOICE_SETS_JA = {
  usagiro: {
    // 開始（「いくぞー！」「よぉーい…」「始まるよ～」「始め」「スタート」など8本）
    start: ["start1", "start2", "start3", "start4", "start5", "start6", "start7", "start8"],
    // 木槌で叩く（「そこだ！」「当たって！」「ドン！」「なんでやねん！」など10本）
    tap: ["tap1", "tap2", "tap3", "tap4", "tap5", "tap6", "tap7", "tap8", "tap9", "tap10"],
    // ヒント（「ヒントだよ」「ヒントです」「ひらめいた！」）
    hint: ["hint1", "hint2", "hint3"],
    // 捕まえた（「つかまえた！」「当ったり～」「大当たり～」「やったーー！」「ぴんぽんぴんぽん」など8本）
    clear: ["clear1", "clear2", "clear3", "clear4", "clear5", "clear6", "clear7", "clear8"],
    // 逃げられた（「逃げられたー！」「残念でした」「はずれ～」「惜っしーい」「そんなあー」など10本）
    fail: ["fail1", "fail2", "fail3", "fail4", "fail5", "fail6", "fail7", "fail8", "fail9", "fail10"],
  },
  pokomaru: {
    // 開始（「つかまえてみなよー！」「お相手しましょう」「よろしくお願いします」）
    start: ["taunt0", "b9start1", "b9start2"],
    // 挑発（「へへん、まだまだー！」「甘い！」「手加減せんかい！」など7本）
    taunt: ["taunt0", "taunt1", "taunt2", "taunt3", "b9taunt1", "b9taunt2", "b9taunt3"],
    // 追い詰められ（「おっとあぶない！」「うっ！」「これは強敵だな…！」など6本）
    panic: ["panic1", "panic2", "panic3", "b9panic1", "b9panic2", "b9panic3"],
    // 捕まった（「やられたー！」「くっ、こんなはずでは……」「か、体がいうことを…」など4本）
    caught: ["caught1", "caught2", "b9caught1", "b9caught2"],
    // 逃げ切った（「バイバーイ！」「やった！」「やるじゃないか！」など4本）
    escape: ["escape1", "escape2", "b9escape1", "b9escape2"],
  },
};

/** その言語で使う台本（日本語だけ62本、ほかは共通の台本） */
export function voiceSetsFor(lang) {
  return lang === "ja" ? VOICE_SETS_JA : VOICE_SETS;
}

export function voiceLangFor(lang) {
  return VOICE_LANGS.includes(lang) ? lang : "en";
}

export function voiceUrl(lang, who, key) {
  return `assets/voices/${voiceLangFor(lang)}/${who}-${key}.mp3`;
}

const lastPick = new Map();

/** 場面ごとにランダムに1本選ぶ（直前と同じものは避ける） */
export function nextVoiceKey(who, situation, lang = "en") {
  const list = (voiceSetsFor(lang)[who] || {})[situation];
  if (!list || !list.length) return null;
  const id = `${lang}:${who}:${situation}`;
  const prev = lastPick.get(id);
  let index = Math.floor(Math.random() * list.length);
  if (list.length > 1 && list[index] === prev) index = (index + 1) % list.length;
  const key = list[index];
  lastPick.set(id, key);
  return key;
}

/** 場面から音声のURLを作る（設定や言語は呼び出し側が渡す） */
export function voiceFor(lang, who, situation) {
  const key = nextVoiceKey(who, situation, lang);
  if (!key) return null;
  return { key, url: voiceUrl(lang, who, key) };
}

/** その言語で使う声のファイルを全部返す（先読み用） */
export function allVoiceUrls(lang) {
  const out = new Set();
  for (const [who, situations] of Object.entries(voiceSetsFor(lang))) {
    for (const keys of Object.values(situations)) {
      for (const key of keys) out.add(voiceUrl(lang, who, key));
    }
  }
  return Array.from(out);
}

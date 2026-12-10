/**
 * ボイスの台本とファイルの置き場所。
 *
 * 音声は 2 系統ある。
 *   - 英語（と英語を使う言語）: tools/gen_voices.py（edge-tts）が作った assets/voices/en/
 *   - 日本語: 書き下ろしのセリフを tools/build9_voices.py が ffmpeg でキャラ別に加工した
 *     assets/voices/ja/（配信中 1.0.0 の声質・トーン・速度に合わせている）
 * 日本語の旧ボイス（edge-tts）はファイルとしては残してあるが、台本からは外した
 * （同じ場面で声が混ざらないように、言語ごとに1系統だけを使う）。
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
 * 日本語の台本（Build 9）。
 *
 * ウサギロー: Build 8 で作った31本（音声は 1.0.0 の高さ・速さに作り直した）。
 * ポコ丸: トモアキさんが新しく用意した男性音声17本から、意味で振り分けた12本。
 *   start  … ステージ開始のひと声
 *   tap    … 木槌で叩くとき
 *   clear  … 捕まえた（勝利）
 *   fail   … 逃げられた（敗北）
 *   hint   … ヒントを出したとき
 *   taunt  … 挑発（余裕があるとき）
 *   panic  … 追い詰められて焦ったとき
 *   caught … 捕まったとき
 *   escape … 逃げ切ったとき
 * ポコ丸のキーは Build 8 までの taunt4〜7 などと混ざらないよう b9 を付けている
 * （1.0.0 の基準音声 pokomaru-taunt1.mp3 などを上書きしないため）。
 */
export const VOICE_SETS_JA = {
  usagiro: {
    // 開始の掛け合い（「よぉーい…」「始まるよ～」「始め」「スタート」も）
    start: ["start3", "start4", "start5", "start6", "start7", "start8"],
    // 木槌で叩く（「ドン！」「なんでやねん！」も）
    tap: ["tap3", "tap4", "tap5", "tap6", "tap7", "tap8", "tap9", "tap10"],
    // ヒントを出したとき（「ヒントだよ」「ヒントです」「ひらめいた！」）
    hint: ["hint1", "hint2", "hint3"],
    // 捕まえた（「当ったり～」「大当たり～」「やったーー！」「ぴんぽんぴんぽん」も）
    clear: ["clear3", "clear4", "clear5", "clear6", "clear7", "clear8"],
    // 逃げられた（「残念でした」「はずれ～」「あとちょっとだったね」「惜っしーい」「ショックー…」「そんなあー」も）
    fail: ["fail3", "fail4", "fail5", "fail6", "fail7", "fail8", "fail9", "fail10"],
  },
  pokomaru: {
    start: ["b9start1", "b9start2"],
    taunt: ["b9taunt1", "b9taunt2", "b9taunt3"],
    panic: ["b9panic1", "b9panic2", "b9panic3"],
    caught: ["b9caught1", "b9caught2"],
    escape: ["b9escape1", "b9escape2"],
  },
};

/** その言語で使う台本（日本語だけ Build 8 の書き下ろし、ほかは共通の台本） */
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

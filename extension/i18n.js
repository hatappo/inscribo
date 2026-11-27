// English message keys with Japanese translations.
/** @type {Record<string, string>} */
const messages = {
  "An inscribo bookmark folder is prepared automatically when you save.": "保存時に inscribo ブックマークフォルダを自動で用意します。",
  "Several inscribo folders were found. Choose one to continue.": "inscribo フォルダが複数あります。保存先を選んでください。",
  "Using an existing folder. Existing bookmarks:": "既存のフォルダを使用しています。登録済みのブックマーク：",
  "Choose a folder again": "保存先を選び直す",
  "Migrate previous comments": "以前のコメントを移行",
  "Manage bookmarks": "ブックマークを管理",
  "Comment storage": "コメントの保存先",
  "Comments are bookmark titles. Line breaks use two spaces.": "コメント本文はブックマーク名になります。改行は半角スペース2つで保存します。",
  "Choose an existing inscribo folder": "既存の inscribo フォルダを選択",
  "Use this folder": "このフォルダを使う",
  "Create a new folder": "新しいフォルダを作る",
  "Previous local comments are kept until migration is verified.": "移行を確認できるまで、以前のコメントは端末内にも保持します。",
  "Retry migration": "移行を再試行",
  "Export previous comments": "以前のコメントを出力",
  "Set up bookmark storage before saving comments.": "先にブックマークの保存先を設定してください。",
  "The comment folder is missing. Choose a folder again.": "保存先フォルダが見つかりません。フォルダを選び直してください。",
  "Choose an inscribo folder or create a new one.": "inscribo フォルダを選ぶか、新しく作成してください。",
  "Multiple bookmarks use this comment URL. Remove the duplicates in Chrome first.": "同じコメントURLのブックマークが重複しています。Chromeで重複を解消してください。",
  "An existing bookmark conflicts with a previous comment. Your previous comments have been kept.": "既存のブックマークと以前のコメントの内容が異なります。以前のコメントは保持しています。",
  "Migration could not be verified. Your previous comments have been kept.": "移行結果を確認できませんでした。以前のコメントは保持しています。",
  "Comment display": "コメントの表示",
  "Hide comments": "非表示",
  "Show comment markers": "表示",
  "Show comment text": "本文も表示",
  "Could not load comment display settings. Reload the panel to try again.": "コメントの表示設定を読み込めませんでした。パネルを再読み込みしてください。",
  "Could not save comment display settings. Please try again.": "コメントの表示設定を保存できませんでした。もう一度お試しください。",
  "The text could not be located. The comment is still saved.": "対象箇所が見つかりません。コメント自体は保存されています。",
  "Could not display comments on this page.": "このページではコメントを表示できませんでした。",
  "Add page comment": "ページにコメントを追加",
  "Show page comments": "このページのコメントを表示",
  "Page comments": "ページコメント",
  "Page comment": "ページコメント",
  "Show comment": "コメントを表示",
  "Edit": "編集",
  "Close": "閉じる",
  "Comment": "コメント",
  "Save comment": "コメントを保存",
  "Delete": "削除",
  "Delete this comment?": "このコメントを削除しますか？",
  "Discard unsaved changes?": "保存していない変更を破棄しますか？",
  "Saved comments": "保存済みのコメント",
  "Export JSON": "JSONを出力",
  "No comments yet.": "コメントはまだありません。",
  "Select text on a page, then right-click to add a comment.": "ページ内の文章を選択し、右クリックからコメントを追加できます。",
  "On another visit, right-click the page and choose Show page comments.": "再訪時はページを右クリックし「このページのコメントを表示」を選んでください。",
  "A new selection is waiting. Save your current comment or discard its changes.": "新しい選択箇所が届いています。編集中のコメントを保存するか、変更を破棄してください。",
  "Open new selection": "新しい選択箇所を開く",
  "This comment changed in another window. Reopen it before saving.": "別の画面でコメントが変更されました。一覧から開き直してください。",
  "Could not save or load comments. Please try again.": "コメントを保存または読み込みできませんでした。もう一度お試しください。",
  "Comment access denied.": "このコメントにはアクセスできません。",
  "Invalid comment.": "コメントの内容が正しくありません。",
  "Invalid comment URL.": "コメントのURLが正しくありません。",
  "Unsupported page.": "このページは対象外です。",
  "Select some page text first.": "通常のページ本文を選択してください。",
  "The selected text cannot be linked reliably.": "選択箇所を一意に特定できません。範囲を少し広げて選択し直してください。",
  "This page is too large to annotate.": "このページは大きすぎるためコメントを表示できません。",
  "Comments currently support top-level HTML pages only.": "現在は通常のHTMLページの本文に対応しています。埋め込みフレーム内は対象外です。",
  "Could not access this page. Try a regular HTML page.": "ページを読み取れませんでした。通常のHTMLページでお試しください。",
  "Could not read the saved settings. Reload the panel to try again.": "設定を読み込めませんでした。パネルを再読み込みしてお試しください。",
  "Click to hide content": "クリックで暗転",
  "Double-click to show content": "ダブルクリックで表示を戻す",
  "Could not save visibility. Content remains hidden. Double-click to try again.": "暗転状態を保存できませんでした。内容は非表示のままです。ダブルクリックで再試行してください。",
  "Could not restore visibility. Content remains hidden. Double-click to show it.": "暗転状態を読み込めませんでした。内容は非表示のままです。ダブルクリックで表示を戻せます。",
  "Language": "表示言語",
  "Automatic (browser)": "自動（ブラウザの言語）",
  "Could not save the language. Please try again.": "言語を保存できませんでした。もう一度お試しください。",
  "Cancel": "キャンセル",
  "Saved": "保存しました",
  "Bookmark folder": "ブックマークのフォルダ",
  "Close settings": "設定を閉じる",
  "Bookmark access was not granted.": "ブックマークへのアクセスが許可されませんでした。",
  "Inscribo settings": "Inscribo の設定"
};
/** @param {unknown} language @returns {'ja' | 'en'} */
const normalize = (language) => language === 'ja' ? 'ja' : 'en';
/** @param {string} key @param {string} [language] @param {Record<string, string | number>} [values] */
function t(key, language = 'en', values = {}) {
  const text = normalize(language) === 'ja' ? messages[key] ?? key : key;
  return text.replace(/\{(\w+)\}/g, (match, name) => String(values[name] ?? match));
}
/** @param {unknown} value @returns {'auto' | 'ja' | 'en'} */
const preference = (value) => value === 'ja' || value === 'en' ? value : 'auto';
/** Respect saved choices, then the browser's ordered language preferences.
 * @param {unknown} value @param {readonly string[]} [languages] @returns {'ja' | 'en'} */
function resolve(value, languages = []) {
  const selected = preference(value);
  if (selected !== 'auto') return selected;
  for (const language of languages) {
    if (/^ja(?:-|$)/i.test(language)) return 'ja';
    if (/^en(?:-|$)/i.test(language)) return 'en';
  }
  return 'en';
}

export const i18n = { normalize, preference, resolve, t };

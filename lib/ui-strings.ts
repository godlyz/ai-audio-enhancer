// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.

/** Every string the site's code uses, in the primary language. */
const primary = {
  skipToContent: "Skip to content",
  menuOpen: "Open menu",
  menuClose: "Close menu",
  guides: "Guides",
  // The tool
  toolLabel: "AI Audio Enhancer",
  dropTitle: "Add your recording",
  dropBody: "Drag a voice recording here, or",
  chooseFile: "Choose file",
  dropHint: "WAV or MP3, up to 200 MB. The file never leaves this device.",
  replaceFile: "Replace file",
  removeFile: "Remove file",
  moreOptions: "More options",
  noiseReduction: "Noise reduction",
  noiseHelp: "0 keeps the room as it was; 20 removes almost everything between words.",
  voiceBrightness: "Voice brightness",
  brightnessHelp: "Adds back the high frequencies a laptop microphone absorbs.",
  enhance: "Enhance this recording",
  addFileFirst: "Add a recording first",
  privacyNote: "The file is read, cleaned and saved in your browser. No audio leaves this device.",
  outputReady: "Your cleaned recording will appear here.",
  outputWorking: "Cleaning your recording",
  stageNoise: "Reducing background noise",
  stageBrightness: "Brightening the voice",
  stageEncode: "Encoding the cleaned file",
  stageMeasure: "Levelling loudness",
  cancel: "Cancel",
  resultTitle: "Enhanced",
  original: "Original",
  play: "Play",
  pause: "Pause",
  playOriginal: "Play original",
  playEnhanced: "Play enhanced",
  seek: "Seek",
  time: "Time",
  of: "of",
  freeTrimNote: "The free tool cleans the first 20 minutes of a longer recording.",
  download: "Download cleaned file",
  downloadWav: "Download WAV",
  fileFormat: "MP3 320 kbps",
  wavFormat: "WAV 16-bit",
  newFile: "Clean another recording",
  emptyFile: "This recording has no audio in it, so the cleaned file is a short silent placeholder.",
  errorNotAudio: "That is not an audio file. Choose a WAV or MP3 recording.",
  errorDecode: "This file could not be read as audio. It may be damaged; try exporting it again as WAV or MP3.",
  errorTooLarge: "This file is over {limit}. Trim it or pick a smaller one.",
  errorCancelled: "Cancelled. Your file is still here if you want to try again.",
  errorEncoding: "The cleaned audio was made but could not be encoded. Try again.",
  errorUnknown: "Something went wrong while cleaning this file. Try again.",
  retry: "Try again",
  // The chrome
  navHome: "Enhancer",
  navPricing: "Pricing",
  navContact: "Contact",
  menuLabel: "Menu",
  footerNavLabel: "Site pages",
  account: "Account",
  footerGroupsTitle: "Site pages",
  backToTop: "Enhance this recording",
  // Contact
  contactName: "Your name",
  contactEmail: "Email for the reply",
  contactMessage: "Message",
  contactSend: "Send message",
  contactSending: "Sending",
  contactSent: "Your message is stored. We reply to the email you gave.",
  contactFailed: "The message could not be stored. Check your connection and try again.",
  checkedOn: "Checked",
  contactInvalid: "Add an email address and a message first.",
  contactRequired: "Required",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}

/** The browser opens web pages only, never files or the links of other programs. */
export function isWebUrl(url: unknown): url is string {
  try {
    return typeof url === 'string' && /^https?:$/.test(new URL(url).protocol)
  } catch {
    return false
  }
}

/** Links end at a space or at Japanese text and punctuation, which often follows without a space. */
const LINK = /https?:\/\/[^\s"<>\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]*[^\s"<>.,;:!?)\]'\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/gi

export const linkIn = (text: string): string | undefined => text.match(LINK)?.find(isWebUrl)

/** The link at this place in the text. */
export function linkAt(text: string, position: number): string | undefined {
  for (const match of text.matchAll(LINK)) {
    if (position >= match.index && position <= match.index + match[0].length && isWebUrl(match[0])) return match[0]
  }
  return undefined
}

export const searchUrl = (words: string): string => `https://www.google.com/search?q=${encodeURIComponent(words)}`

/** Devices at home and servers on this computer rarely offer https. */
const LOCAL = /^(localhost|[^/:]+\.local|\d+(\.\d+){3})(?=[:/?#]|$)/i

/** What the address field leads to: the page itself, or a search for the words. Empty for no input. */
export function toWebUrl(input: string): string {
  const text = input.trim()
  if (!text) return ''
  if (/^https?:\/\//i.test(text) && isWebUrl(text)) return text
  const looksLikeAddress = /^(localhost|\d{1,3}(\.\d{1,3}){3}|([\p{L}\p{N}-]+\.)+\p{L}{2,})(:\d+)?([/?#]\S*)?$/iu
  const address = `${LOCAL.test(text) ? 'http' : 'https'}://${text}`
  return looksLikeAddress.test(text) && isWebUrl(address) ? address : searchUrl(text)
}

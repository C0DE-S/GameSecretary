/** The browser opens web pages only, never files or the links of other programs. */
export function isWebUrl(url: unknown): url is string {
  try {
    return typeof url === 'string' && /^https?:$/.test(new URL(url).protocol)
  } catch {
    return false
  }
}

const SEARCH = 'https://www.google.com/search?q='

/** What the address field leads to: the page itself, or a search for the words. Empty for no input. */
export function toWebUrl(input: string): string {
  const text = input.trim()
  if (!text) return ''
  if (/^https?:\/\//i.test(text) && isWebUrl(text)) return text
  const looksLikeAddress = /^(localhost|\d{1,3}(\.\d{1,3}){3}|([\p{L}\p{N}-]+\.)+\p{L}{2,})(:\d+)?([/?#]\S*)?$/iu
  if (looksLikeAddress.test(text) && isWebUrl(`https://${text}`)) return `https://${text}`
  return SEARCH + encodeURIComponent(text)
}

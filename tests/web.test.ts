import { expect, it } from 'vitest'
import { isWebUrl, toWebUrl } from '../src/shared/web'

it.each([
  ['https://example.com/a?b=c', 'https://example.com/a?b=c'],
  ['example.com', 'https://example.com'],
  [' wiki.example.co.jp/ページ ', 'https://wiki.example.co.jp/ページ'],
  ['日本語.jp', 'https://日本語.jp'],
  ['localhost:3000/x', 'https://localhost:3000/x'],
  ['ボス 弱点', 'https://www.google.com/search?q=%E3%83%9C%E3%82%B9%20%E5%BC%B1%E7%82%B9'],
  ['v1.2 patch', 'https://www.google.com/search?q=v1.2%20patch'],
  ['javascript:alert(1)', 'https://www.google.com/search?q=javascript%3Aalert(1)'],
  ['file:///c:/x', 'https://www.google.com/search?q=file%3A%2F%2F%2Fc%3A%2Fx'],
  ['  ', '']
])('%j leads to %s', (input, url) => expect(toWebUrl(input)).toBe(url))

it.each(['file:///etc/passwd', 'javascript:1', 'steam://run/1', 'gs-image://file/a.png', '', null, 5])('%j is no web page', (url) =>
  expect(isWebUrl(url)).toBe(false)
)

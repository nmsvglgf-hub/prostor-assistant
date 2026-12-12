// Логотипы застройщиков: SVG с чужого сайта пропускается, только если в нём нет ничего исполняемого или внешнего.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSvg } from './kv-logos.mjs';

test('cleanSvg пропускает рисунок и отвергает скрипты, обработчики и внешние ссылки', () => {
  assert.match(cleanSvg('<?xml version="1.0"?><svg viewBox="0 0 10 10"><path d="M0 0h10"/><use href="#a"/></svg>'), /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox/);
  for (const bad of [
    '<svg><script>alert(1)</script></svg>', '<svg onload="alert(1)"><path/></svg>', '<svg><a href="https://x"><path/></a></svg>',
    '<svg><image href="https://x/y.png"/></svg>', '<svg><use xlink:href="//x/s.svg#a"/></svg>', '<svg><style>@import "x.css"</style></svg>',
    '<svg><rect style="fill:url(https://x)"/></svg>', '<svg><foreignObject><div/></foreignObject></svg>', '<div><svg></svg></div>'
  ]) assert.equal(cleanSvg(bad), null, bad);
  assert.ok(cleanSvg('<svg><rect fill="url(#g)"/><image href="data:image/png;base64,AAAA"/></svg>'));
});

// Mac and Windows programs often write a Chinese character into a PDF as the radical that looks just like it (⻅ for 见).
// It looks right, but no dictionary, search or question knows it. The first block converts by Unicode's own rule, the second needs a list.
const twins: Record<string, string> = Object.fromEntries([..."⺟母⺠民⻁虎⻄西⻅见⻆角⻉贝⻋车⻓长⻔门⻘青⻙韦⻚页⻛风⻜飞⻝食⻢马⻣骨⻤鬼⻥鱼⻦鸟⻧卤⻨麦⻩黄⻬齐⻮齿⻰龙⻳龟"].flatMap((c, i, all) => (i % 2 ? [] : [[c, all[i + 1]]])));
export const RADICAL = /[\u2e80-\u2fdf]/;
export const asCharacters = (text: string) => text.replace(/[\u2e80-\u2fdf]/g, (c) => twins[c] ?? c.normalize("NFKC"));

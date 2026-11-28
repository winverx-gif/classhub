/**
 * `@meting/core` 没带类型声明，这里补一份最小的（2026-11-28）。
 * 只声明我们实际用到的几个方法，返回值都是 JSON 字符串 / 文本。
 */
declare module '@meting/core' {
  export default class Meting {
    constructor(server: string);
    /** 打开统一格式化（返回 {name, artist, url, pic, lrc} 结构） */
    format(enable: boolean): this;
    site(server: string): this;
    cookie(cookie: string): this;
    playlist(id: string | number): Promise<string>;
    url(id: string | number, br?: number): Promise<string>;
    pic(id: string | number, size?: number): Promise<string>;
    lyric(id: string | number): Promise<string>;
    search(keyword: string, option?: { page?: number; limit?: number }): Promise<string>;
    song(id: string | number): Promise<string>;
  }
}

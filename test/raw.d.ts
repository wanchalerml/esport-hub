/** vite `?raw` import (ใช้อ่าน wrangler.jsonc ในเทสต์ค่าเริ่มต้น production) */
declare module "*?raw" {
  const s: string;
  export default s;
}

/** vite import.meta.glob (ใช้ใน test/i18n.test.ts) */
interface ImportMeta {
  glob(pattern: string | string[], opts: { query: string; import: string; eager: boolean }): Record<string, unknown>;
}

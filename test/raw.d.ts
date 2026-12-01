/** vite `?raw` import (ใช้อ่าน wrangler.jsonc ในเทสต์ค่าเริ่มต้น production) */
declare module "*?raw" {
  const s: string;
  export default s;
}

/**
 * วัดเวลาต่อคำขอ (#esport-speed): Server-Timing = cold start · D1 (จำนวนครั้ง + เวลารวม) · รวมทั้งหมด
 * ห่อ D1 ด้วย Proxy นับเวลาเฉพาะ first/all/run/raw/batch/exec (ไม่แตะผลลัพธ์/สิทธิ์)
 * ดูได้ใน DevTools → Network → Timing หรือ `curl -sI` (ไม่มีข้อมูลผู้ใช้ใน header)
 */
import { AppError } from "./errors";
export interface ReqStats {
  d1: number;
  d1Ms: number;
  /** อ่านซ้ำในคำขอเดียว (SQL + ค่าเดียวกัน) ที่ไม่ต้องไป D1 */
  dedup?: number;
  /** cache อ่านซ้ำเฉพาะในคำขอนี้ · เขียนอะไรก็ตาม = ล้าง (ไม่ข้ามคำขอ ไม่ข้ามผู้ใช้) */
  reads?: Map<string, Promise<unknown>>;
  /** โหมดอ่านอย่างเดียวช่วงย้าย D1 (#esport-d1-apac): เขียน = 503 maintenance */
  readonly?: boolean;
}

function blockWrite(st: ReqStats) {
  if (st.readonly) throw new AppError("maintenance", 503);
}

const TIMED = new Set(["first", "all", "run", "raw"]);

const READ_ONLY = /^\s*(SELECT|WITH)\b/i;

function timeStmt<T extends object>(stmt: T, st: ReqStats, sql: string, params: unknown[] = []): T {
  return new Proxy(stmt, {
    get(target, prop, recv) {
      if (prop === "__raw") return target;
      const v = Reflect.get(target, prop, recv);
      if (typeof v !== "function") return v;
      if (prop === "bind") return (...a: unknown[]) => timeStmt(v.apply(target, a) as object, st, sql, a);
      if (typeof prop === "string" && TIMED.has(prop)) {
        const run = async (...a: unknown[]) => {
          const t = performance.now();
          try {
            return await v.apply(target, a);
          } finally {
            st.d1++;
            st.d1Ms += performance.now() - t;
          }
        };
        // อ่านซ้ำแบบเดิมเป๊ะในคำขอเดียว (เช่นสถานะบัญชีตัวเองที่ authz ถาม 4–5 ครั้ง) → ใช้ผลเดิม
        if (st.reads && prop !== "run" && READ_ONLY.test(sql)) {
          return (...a: unknown[]) => {
            const key = `${prop}\u0000${sql}\u0000${JSON.stringify(params)}\u0000${JSON.stringify(a)}`;
            const hit = st.reads!.get(key);
            if (hit) {
              st.dedup = (st.dedup ?? 0) + 1;
              return hit.then((r) => structuredClone(r));
            }
            const p = run(...a);
            st.reads!.set(key, p);
            p.catch(() => st.reads!.delete(key));
            return p.then((r) => structuredClone(r));
          };
        }
        // เขียน = ล้าง cache อ่านของคำขอนี้ (อ่านหลังเขียนต้องเห็นค่าใหม่)
        return (...a: unknown[]) => {
          if (prop === "run" || !READ_ONLY.test(sql)) blockWrite(st);
          st.reads?.clear();
          return run(...a);
        };
      }
      return v.bind(target);
    },
  });
}

export function timeDb(db: D1Database, st: ReqStats): D1Database {
  return new Proxy(db, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      if (typeof v !== "function") return v;
      if (prop === "prepare")
        return (sql: string) => {
          if ((globalThis as { __PERF_SQL?: boolean }).__PERF_SQL) console.log("[sql]", sql.replace(/\s+/g, " ").slice(0, 110));
          return timeStmt(v.call(target, sql) as object, st, sql);
        };
      if (prop === "batch" || prop === "exec") {
        return async (...a: unknown[]) => {
          blockWrite(st);
          st.reads?.clear();
          const t = performance.now();
          try {
            // batch รับ statement ที่ห่อแล้ว → ส่งตัวจริงให้ D1
            const args = prop === "batch" ? [(a[0] as object[]).map((s) => (s as { __raw?: object }).__raw ?? s)] : a;
            return await v.apply(target, args);
          } finally {
            st.d1++;
            st.d1Ms += performance.now() - t;
          }
        };
      }
      return v.bind(target);
    },
  });
}

let warm = false;
/** cold = คำขอแรกของ isolate นี้ (โหลดโค้ด + เริ่ม Next) */
export function takeCold(): boolean {
  const c = !warm;
  warm = true;
  return c;
}

export function serverTiming(st: ReqStats, totalMs: number, cold: boolean): string {
  const parts = [`total;dur=${totalMs.toFixed(1)}`, `d1;dur=${st.d1Ms.toFixed(1)};desc="${st.d1} queries${st.dedup ? ` +${st.dedup} dedup` : ""}"`];
  if (cold) parts.push('cold;desc="isolate start"');
  return parts.join(", ");
}

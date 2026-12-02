"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { readAutoDefault, writeAutoDefault } from "../c/[room]/Translate";

/** ค่าเริ่มต้นแปลอัตโนมัติ (#esport-translate) — เก็บในเครื่องนี้ · แต่ละแชทปรับเองได้ */
export function AutoTranslateDefault({ u }: { u: UI }) {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(readAutoDefault()), []);
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked);
          writeAutoDefault(e.target.checked);
        }}
      />{" "}
      {u.autoTranslateDefault}
    </label>
  );
}

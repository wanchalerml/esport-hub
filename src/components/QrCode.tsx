"use client";
import qrcode from "qrcode-generator";
import { useMemo } from "react";

/** QR ของลิงก์ (สร้างในเครื่อง ไม่เรียกบริการภายนอก) */
export function QrCode({ value, label }: { value: string; label: string }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [value]);
  return <div className="qr" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}

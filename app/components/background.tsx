import { useEffect, useState } from "react";
import { useSessionStore } from "~/stores/useSessionStore";

export const IMAGE_NAMES = [
  "bg",
  "bg1",
  "bg2",
  "bg3",
  "bg4",
  "bg5",
  "bg6",
  "bg7",
  "bg8",
  "bg9",
];

export function Background() {
  const { config } = useSessionStore();
  const [current, setCurrent] = useState(0);
  const [visible, setVisible] = useState(0);
  const opacity = config?.backgroundOpacity ?? 0.12;

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrent((prev) => (prev + 1) % IMAGE_NAMES.length);
      setVisible((prev) => (prev === 0 ? 1 : 0));
    }, 20000);

    return () => clearInterval(interval);
  }, [IMAGE_NAMES.length]);

  return config?.showBackground ? (
    <>
      <div
        className="fixed inset-0 transition-opacity duration-2000 pointer-events-none"
        style={{
          background: `url('/images/${IMAGE_NAMES[visible === 0 ? current : (current + IMAGE_NAMES.length - 1) % IMAGE_NAMES.length]}.jpg') center/cover no-repeat`,
          opacity: visible === 0 ? opacity : 0,
          // Lớp trên cùng của app: trên nội dung (z-10), header (z-30),
          // nav (z-40) và cả dialog/scanner (z-50); dưới Toaster (z-[100])
          // và Lightbox. pointer-events-none nên không chặn sự kiện.
          zIndex: 60,
        }}
      />

      <div
        className="fixed inset-0 transition-opacity duration-2000 pointer-events-none"
        style={{
          background: `url('/images/${IMAGE_NAMES[visible === 1 ? current : (current + IMAGE_NAMES.length - 1) % IMAGE_NAMES.length]}.jpg') center/cover no-repeat`,
          opacity: visible === 1 ? opacity : 0,
          zIndex: 60,
          backgroundPosition: "center"
        }}
      />
    </>
  ) : null;
}

import type { ReactNode } from "react";

type CaptureView = "overview" | "studio" | "rules" | "chat" | "analytics";

export function LaptopCapture({ view, alt, hero = false }: { view: CaptureView; alt: string; hero?: boolean }) {
  return (
    <picture>
      <source
        type="image/webp"
        srcSet={`/landing/${view}-384.webp 384w, /landing/${view}-512.webp 512w, /landing/${view}-768.webp 768w, /landing/${view}-1440.webp 1440w`}
        sizes="(max-width: 640px) 67vw, (max-width: 1300px) 55vw, 720px"
      />
      <img
        src={`/landing/${view}-768.webp`}
        alt={alt}
        width={1440}
        height={900}
        loading={hero ? "eager" : "lazy"}
        decoding="async"
        fetchPriority={hero ? "high" : "auto"}
      />
    </picture>
  );
}

export function Laptop({ children, kind }: { children: ReactNode; kind: "silver" | "graphite" }) {
  return (
    <div className={`lp-laptop lp-laptop-${kind}`}>
      <div className="lp-laptop-lid">
        <div className="lp-laptop-screen">{children}</div>
        <span className="lp-laptop-camera" aria-hidden="true" />
      </div>
      <div className="lp-laptop-base" aria-hidden="true" />
    </div>
  );
}

export function Phone({ children }: { children: ReactNode }) {
  return (
    <div className="lp-phone">
      <div className="lp-phone-screen">{children}</div>
      <span className="lp-phone-island" aria-hidden="true" />
    </div>
  );
}

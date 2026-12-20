import { sanitizeRichText } from "@/lib/content/sanitize";
import type { ContentBundle } from "@/lib/content/registry";

interface LandingSectionsProps {
  sections: ContentBundle["sections"];
}

export function LandingSections({ sections }: LandingSectionsProps) {
  if (!sections || sections.length === 0) return null;

  return (
    <div className="mx-auto w-full max-w-md space-y-3 px-4 pb-8">
      {sections
        .filter((s) => s.isVisible && s.sectionType !== "hero")
        .map((sec) => {
          const cfg = sec.config ?? {};

          if (sec.sectionType === "steps") {
            const items = Array.isArray(cfg.items)
              ? (cfg.items as Array<{ title?: string; body?: string }>)
              : [];
            return (
              <section
                key={sec.id}
                className="rounded-2xl border border-brand-line bg-brand-cream p-4"
              >
                <h2 className="font-serif text-base font-bold text-brand-brown">
                  {sec.title}
                </h2>
                <ol className="mt-2.5 space-y-2 text-xs">
                  {items.map((item, idx) => (
                    <li key={idx} className="flex gap-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-brown font-mono text-[11px] font-bold text-brand-gold">
                        {idx + 1}
                      </span>
                      <div>
                        <div className="font-bold text-brand-brown">{item.title}</div>
                        <div className="text-brand-muted">{item.body}</div>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            );
          }

          if (sec.sectionType === "faq") {
            const items = Array.isArray(cfg.items)
              ? (cfg.items as Array<{ q?: string; a?: string }>)
              : [];
            return (
              <section
                key={sec.id}
                className="rounded-2xl border border-brand-line bg-brand-cream p-4"
              >
                <h2 className="font-serif text-base font-bold text-brand-brown">
                  {sec.title}
                </h2>
                <div className="mt-2.5 space-y-2.5 text-xs">
                  {items.map((item, idx) => (
                    <div key={idx} className="border-b border-brand-line pb-2 last:border-b-0 last:pb-0">
                      <div className="font-bold text-brand-brown">{item.q}</div>
                      <div className="mt-0.5 text-brand-muted">{item.a}</div>
                    </div>
                  ))}
                </div>
              </section>
            );
          }

          if (sec.sectionType === "text" || sec.sectionType === "banner") {
            const html =
              typeof cfg.bodyHtml === "string"
                ? sanitizeRichText(cfg.bodyHtml)
                : "";
            return (
              <section
                key={sec.id}
                className="rounded-2xl border border-brand-line bg-brand-cream p-4 text-xs text-brand-text"
              >
                <h2 className="font-serif text-base font-bold text-brand-brown">
                  {sec.title}
                </h2>
                {html && (
                  <div
                    className="mt-1.5 leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: html }}
                  />
                )}
              </section>
            );
          }

          if (sec.sectionType === "contact") {
            return (
              <section
                key={sec.id}
                className="rounded-2xl border border-brand-line bg-brand-cream p-4 text-xs text-brand-muted"
              >
                <h2 className="font-serif text-base font-bold text-brand-brown">
                  {sec.title}
                </h2>
                {typeof cfg.address === "string" && <p className="mt-1">{cfg.address}</p>}
                {typeof cfg.phone === "string" && <p className="mt-0.5">{cfg.phone}</p>}
              </section>
            );
          }

          return (
            <section
              key={sec.id}
              className="rounded-2xl border border-brand-line bg-brand-cream p-4 text-xs"
            >
              <h2 className="font-serif text-base font-bold text-brand-brown">
                {sec.title}
              </h2>
              {typeof cfg.subheading === "string" && (
                <p className="mt-1 text-brand-muted">{cfg.subheading}</p>
              )}
            </section>
          );
        })}
    </div>
  );
}

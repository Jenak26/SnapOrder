import Image from "next/image";

type SwiggyAttributionVariant = "inline" | "footer" | "powered-by";

interface Props {
  variant: SwiggyAttributionVariant;
  className?: string;
}

const SWIGGY_URL = "https://www.swiggy.com";

/**
 * Builders Club attribution. Swiggy's orange is close enough to the page's
 * chilli that a filled badge would read as SnapOrder's own accent, so the
 * attribution stays a quiet typographic credit and keeps the brand name
 * legible: which is the point of the requirement.
 *
 * `inline` and `footer` appear only in the demo, where nothing comes from
 * Swiggy, so they label the data as sample data instead.
 */
export default function SwiggyAttribution({ variant, className = "" }: Props) {
  if (variant === "inline") {
    return (
      <span className={`mono inline-flex items-center gap-1.5 text-[10px] font-medium text-ink-3 ${className}`}>
        <span className="h-1 w-1 rounded-full bg-chilli" aria-hidden="true" />
        Sample
      </span>
    );
  }

  if (variant === "powered-by") {
    return (
      <a
        href={SWIGGY_URL}
        target="_blank"
        rel="noreferrer"
        className={`inline-flex items-center gap-2 text-[14px] font-medium text-ink ${className}`}
      >
        <Image src="/swiggy-square.jpg" alt="" width={24} height={24} className="rounded-[20%]" />
        Powered by Swiggy
      </a>
    );
  }

  return (
    <p className={`label border-t border-rule pt-3 text-center text-[9px] leading-relaxed ${className}`}>
      Demo with sample data. No real order is placed.
    </p>
  );
}

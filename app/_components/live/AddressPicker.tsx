"use client";

import { MapPin } from "lucide-react";
import { useLiveStore } from "@/app/_lib/liveStore";

export default function AddressPicker({ id }: { id: string }) {
  const { connected, addresses, addressId, selectAddress, busy } = useLiveStore();
  if (!connected) return null;

  if (addresses.length === 0) {
    return (
      <p className="text-[13px] text-ink-2">
        No saved addresses found. Add one in the Swiggy app, then reload this page.
      </p>
    );
  }

  return (
    <label htmlFor={id} className="block w-full min-w-0">
      <span className="label flex items-center gap-1.5">
        <MapPin size={12} className="text-chilli" /> Deliver to
      </span>
      <select
        id={id}
        value={addressId ?? ""}
        disabled={busy}
        onChange={(e) => selectAddress(e.target.value)}
        className="mt-2 h-11 w-full truncate rounded-full border border-rule bg-card px-4 text-[16px] text-ink sm:text-[14px]"
      >
        {addresses.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}: {a.line}
          </option>
        ))}
      </select>
    </label>
  );
}

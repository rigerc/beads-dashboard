import { useState, type JSX } from "react";

import { cn } from "@/lib/utils";
import { getProjectMonogram, getProjectMonogramColorClass } from "@/lib/projectMonogram";

interface IProjectIconProps {
  name: string;
  /** URL of the project's discovered icon; without one, or when it fails to load, a letter tile is shown. */
  iconUrl?: string | null;
}

export function ProjectIcon({ name, iconUrl }: IProjectIconProps): JSX.Element {
  // Remember which URL failed, so a new icon version gets a fresh attempt.
  const [failedIconUrl, setFailedIconUrl] = useState<string | null>(null);
  const showImage = Boolean(iconUrl) && iconUrl !== failedIconUrl;

  return (
    <span
      data-testid="ProjectIcon"
      className={cn(
        "flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md",
        showImage ? "bg-surface transition-colors group-hover:bg-elevated" : getProjectMonogramColorClass(name),
      )}
    >
      {showImage && iconUrl ? (
        <img
          src={iconUrl}
          alt=""
          className="size-5 object-contain"
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailedIconUrl(iconUrl)}
        />
      ) : (
        <span aria-hidden="true" className="text-sm font-semibold leading-none">
          {getProjectMonogram(name)}
        </span>
      )}
    </span>
  );
}

import type { JSX } from "preact";

const paths = {
  search: "m21 21-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  mail: "M3 5h18v14H3zM3 6l9 7 9-7",
  shieldCheck: "M12 22c5-2 8-6 8-11V5l-8-3-8 3v6c0 5 3 9 8 11Zm-3-10 2 2 4-4",
  shieldOff: "M12 22c5-2 8-6 8-11V5l-8-3-8 3v6c0 5 3 9 8 11Zm-2-12 4 4m0-4-4 4",
  reset: "M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7",
  revoke: "M2 5h20v13H2zM8 22h8m-4-4v4m-2-13 4 4m0-4-4 4",
  trash: "M3 6h18M5 6l1 15h12l1-15M9 6V3h6v3m-5 4v7m4-7v7",
  userAdd: "M14 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m16-13v8m-4-4h8M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  userRemove: "M14 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m12-9h8M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  check: "m5 12 4 4L19 6",
  cancel: "m6 6 12 12M18 6 6 18",
  sort: "m8 9 4-4 4 4m-8 6 4 4 4-4",
  sortUp: "M12 19V5m-6 6 6-6 6 6",
  sortDown: "M12 5v14m-6-6 6 6 6-6",
};

export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      class="icon"
      aria-hidden="true"
      focusable="false"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function IconButton({ icon, label, class: className, ...props }: JSX.IntrinsicElements["button"] & { icon: IconName; label: string }) {
  return (
    <button type="button" {...props} class={`icon-button ${className ?? ""}`} title={label} aria-label={label}>
      <Icon name={icon} />
    </button>
  );
}

export function Icon({
  name,
  size = 20,
}: {
  name:
    | "file"
    | "upload"
    | "check"
    | "clock"
    | "arrow"
    | "chevron"
    | "search"
    | "download"
    | "fix"
    | "info";
  size?: number;
}) {
  const paths = {
    file: (
      <>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
        <path d="M14 2v6h6M8 13h8M8 17h5" />
      </>
    ),
    upload: (
      <>
        <path className="transfer-arrow" d="M12 16V3m-5 5 5-5 5 5" />
        <path d="M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
      </>
    ),
    check: <path pathLength="1" d="m5 12 4 4L19 6" />,
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    chevron: <path d="m8 10 4 4 4-4" />,
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 4 4" />
      </>
    ),
    download: (
      <>
        <path className="transfer-arrow" d="M12 3v13m-5-5 5 5 5-5" />
        <path d="M4 17v4h16v-4" />
      </>
    ),
    fix: (
      <>
        <path d="m14 3 1 4 4 1-4 1-1 4-1-4-4-1 4-1 1-4ZM6 13l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3Z" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6M12 7v.01" />
      </>
    ),
  };
  return (
    <svg
      className={`icon-${name}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

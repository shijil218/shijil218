export function Logo({ size = 28 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="grid place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-fuchsia-500 text-[0.55em] font-bold text-white shadow-lg shadow-brand-600/30"
    >
      <span style={{ fontSize: size * 0.42 }}>AI</span>
    </div>
  );
}

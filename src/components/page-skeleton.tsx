// Grey shapes in the layout of the page that's loading, so the screen settles
// into place instead of jumping from "Loading…" to content. Screen readers hear
// one "Loading" message; the shapes themselves are hidden from them.
type Variant = "home" | "missions" | "list" | "you";

const Bar = ({ w, h = 12 }: { w: string; h?: number }) => <span className="skeleton-bar" style={{ width: w, height: h }} />;

function Card({ height, children }: { height?: number; children?: React.ReactNode }) {
  return <div className="skeleton-card" style={height ? { minHeight: height } : undefined}>{children}</div>;
}

function Row() {
  return (
    <div className="skeleton-row">
      <span className="skeleton-dot" />
      <span className="skeleton-lines"><Bar w="62%" /><Bar w="38%" h={10} /></span>
      <Bar w="36px" h={14} />
    </div>
  );
}

export function PageSkeleton({ variant }: { variant: Variant }) {
  return (
    <div className="page-skeleton" role="status" aria-busy="true">
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="page-skeleton-shapes">
        <Bar w="44%" h={28} />
        {variant === "home" && <>
          <Card height={236}>
            <div className="skeleton-split"><span className="skeleton-lines"><Bar w="36%" h={10} /><Bar w="62%" h={36} /></span><span className="skeleton-lines skeleton-end"><Bar w="44px" h={10} /><Bar w="64px" h={20} /></span></div>
            <Bar w="100%" h={8} />
            <Bar w="100%" h={56} />
          </Card>
          <Card height={112}>
            <div className="skeleton-split"><span className="skeleton-ring" /><span className="skeleton-lines"><Bar w="30%" h={10} /><Bar w="80%" h={16} /><Bar w="90%" h={22} /></span></div>
          </Card>
          <Bar w="34%" h={16} />
          <Card><Row /><Row /></Card>
        </>}
        {variant === "missions" && <>
          <Bar w="100%" h={52} />
          <Card><Row /><Row /><Row /></Card>
        </>}
        {variant === "you" && <>
          <Card height={170}>
            <div className="skeleton-split"><span className="skeleton-ring" /><span className="skeleton-lines"><Bar w="30%" h={10} /><Bar w="60%" h={18} /><Bar w="45%" h={14} /></span></div>
          </Card>
          <Card height={230}><Bar w="40%" h={16} /><Bar w="100%" h={120} /></Card>
          <Card height={300}><Bar w="50%" h={16} /><Bar w="100%" h={200} /></Card>
        </>}
        {variant === "list" && <Card><Row /><Row /><Row /><Row /><Row /></Card>}
      </div>
    </div>
  );
}

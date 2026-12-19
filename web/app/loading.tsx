export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden">
        <div className="hf-loadbar h-full w-1/3 bg-accent" />
      </div>
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="hf-skeleton h-9 w-64" />
        <div className="hf-skeleton mt-4 h-5 w-full max-w-xl" />
        <div className="hf-skeleton mt-10 h-48 w-full" />
      </div>
    </div>
  );
}

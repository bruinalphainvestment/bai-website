export default function StatusLoading() {
  return (
    <div className="ap-shell pt-10 md:pt-16">
      <p role="status" className="sr-only">
        Loading application status
      </p>
      <div aria-hidden="true">
        <div className="ap-skeleton h-12 w-4/5 max-w-xl" />
        <div className="ap-skeleton mt-8 h-5 w-full max-w-lg" />
        <div className="ap-skeleton mt-3 h-5 w-3/4 max-w-md" />
      </div>
    </div>
  );
}

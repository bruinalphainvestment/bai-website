/** The form's frame, so the questions arrive without the page jumping. */
export default function FormLoading() {
  return (
    <div className="ap-form-grid">
      <p role="status" className="sr-only">
        Loading your application
      </p>
      <div aria-hidden="true" className="ap-rail">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="ap-skeleton mb-6 ml-7 h-5 w-40" />
        ))}
      </div>
      <div aria-hidden="true" className="pt-8 lg:pt-12">
        <div className="ap-skeleton h-11 w-3/5" />
        {[0, 1, 2].map((row) => (
          <div key={row} className="mt-12">
            <div className="ap-skeleton h-5 w-2/5" />
            <div className="ap-skeleton mt-4 h-14" />
          </div>
        ))}
      </div>
    </div>
  );
}

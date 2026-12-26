/** The yellow band a page opens with, continuing the site header above it. */
export function Sign({
  children,
  className = 'pb-11',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className="-mt-px flow-root bg-sign text-on-sign">
      <div className={`wrap ${className}`}>{children}</div>
    </div>
  );
}

/** Headline, a line or two about the page, and what to do first. */
export function SignOpening({
  title,
  about,
  large = false,
  children,
}: {
  title: string;
  large?: boolean;
  about: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Sign>
      <h1
        className={`heading mt-4 -ml-0.5 leading-[0.97] tracking-[-0.015em] md:mt-7 ${
          large ? 'text-[clamp(44px,8.1vw,104px)]' : 'text-[clamp(40px,6.8vw,88px)]'
        }`}
      >
        {title}
      </h1>
      <div className="mt-6 grid gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-end">
        <p className="max-w-[56ch] text-lg leading-[27px] font-medium text-pretty md:text-xl md:leading-[30px]">
          {about}
        </p>
        {children}
      </div>
    </Sign>
  );
}

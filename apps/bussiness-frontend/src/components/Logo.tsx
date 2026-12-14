import { cx } from './ui';

export function Logo({ large, inverted }: { large?: boolean; inverted?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-2 font-semibold tracking-tight', large ? 'text-2xl' : 'text-base', inverted ? 'text-white' : 'text-slate-900')}>
      <span aria-hidden className={cx('grid place-items-center rounded-md bg-brand-600 font-bold text-white', large ? 'size-9 text-lg' : 'size-7 text-sm')}>
        C
      </span>
      Cuadra<span className={inverted ? 'text-brand-200' : 'text-brand-600'}>ERP</span>
    </span>
  );
}

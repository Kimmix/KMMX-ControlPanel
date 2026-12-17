import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';
import type { DotIconName } from '../../assets/dot-icons';
import { DotIcon } from './DotIcon';
import styles from './Option.module.css';

type OptionProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'icon'> & { icon?: DotIconName | undefined; children: ComponentChildren };

/** A bordered option button; pass aria-pressed for a toggle. */
export function Option({ icon, children, class: className, ...rest }: OptionProps) {
  return (
    <button type="button" class={[styles.option, className].filter(Boolean).join(' ')} {...rest}>
      {icon && <DotIcon name={icon} />}{children}
    </button>
  );
}

export const optionGrid = styles.grid;

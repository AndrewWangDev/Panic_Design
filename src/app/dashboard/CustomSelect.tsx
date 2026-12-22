import React, { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown } from 'lucide-react';
import styles from './CustomSelect.module.css';

interface Option {
  value: string;
  label: string;
  icon?: string;
}

interface CustomSelectProps {
  options: Option[];
  value: string;
  onChange: (val: string) => void;
  className?: string;
  size?: 'normal' | 'large';
  children?: React.ReactNode;
  iconOnlyTrigger?: boolean;
  ariaLabel?: string;
  keepOpenValues?: string[];
}

export default function CustomSelect({
  options,
  value,
  onChange,
  className,
  size = 'normal',
  children,
  iconOnlyTrigger,
  ariaLabel,
  keepOpenValues,
}: CustomSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() => {
    const idx = options.findIndex((opt) => opt.value === value);
    return idx >= 0 ? idx : 0;
  });
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();

  const selectedIndex = Math.max(0, options.findIndex((opt) => opt.value === value));
  const selectedOption = options[selectedIndex] || options[0];

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const openMenu = (initialIndex?: number) => {
    setActiveIndex(initialIndex !== undefined ? initialIndex : selectedIndex);
    setIsOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setIsOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  };

  const selectOption = (optValue: string) => {
    onChange(optValue);
    if (!keepOpenValues?.includes(optValue)) {
      closeMenu(true);
    }
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (options.length === 0) return;

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!isOpen) {
          openMenu(selectedIndex);
        } else {
          setActiveIndex((prev) => (prev + 1) % options.length);
        }
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (!isOpen) {
          openMenu(selectedIndex);
        } else {
          setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
        }
        break;
      case 'Home':
        if (isOpen) {
          event.preventDefault();
          setActiveIndex(0);
        }
        break;
      case 'End':
        if (isOpen) {
          event.preventDefault();
          setActiveIndex(options.length - 1);
        }
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (!isOpen) {
          openMenu(selectedIndex);
        } else {
          const activeOpt = options[activeIndex];
          if (activeOpt) selectOption(activeOpt.value);
        }
        break;
      case 'Escape':
        if (isOpen) {
          event.preventDefault();
          closeMenu(true);
        }
        break;
      case 'Tab':
        if (isOpen) {
          setIsOpen(false);
        }
        break;
      default:
        break;
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const isInputTarget = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
      return;
    }

    if (isInputTarget) return;

    if (event.key === 'ArrowDown' && options.length > 0) {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
    } else if (event.key === 'ArrowUp' && options.length > 0) {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
    } else if (event.key === 'Enter' && options[activeIndex]) {
      event.preventDefault();
      selectOption(options[activeIndex].value);
    }
  };

  const activeOptionId = isOpen && options[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div className={styles.selectContainer} ref={dropdownRef}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        className={`${styles.selectTrigger} ${size === 'large' ? styles.largeTrigger : ''} ${isOpen ? styles.open : ''} ${className || ''}`}
        onClick={() => (isOpen ? closeMenu(false) : openMenu(selectedIndex))}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>
          {iconOnlyTrigger && selectedOption?.icon ? selectedOption.icon : selectedOption?.label}
        </span>
        <ChevronDown size={16} aria-hidden="true" className={`${styles.icon} ${isOpen ? styles.iconOpen : ''}`} />
      </button>
      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={styles.dropdownMenu}
          onKeyDown={handleMenuKeyDown}
        >
          {options.map((opt, idx) => (
            <div
              key={opt.value}
              id={`${listboxId}-opt-${idx}`}
              role="option"
              aria-selected={opt.value === value}
              className={`${styles.option} ${opt.value === value ? styles.selected : ''} ${idx === activeIndex ? styles.activeOption : ''}`}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => selectOption(opt.value)}
            >
              {opt.icon && <span style={{ marginRight: '8px' }} aria-hidden="true">{opt.icon}</span>}
              {opt.label}
            </div>
          ))}
          {children}
        </div>
      )}
    </div>
  );
}

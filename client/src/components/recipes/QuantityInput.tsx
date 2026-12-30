import React, { useState, useEffect } from 'react';
import { isValidQuantityInput } from '../../utils/recipeUtils';

interface QuantityInputProps {
    value: string | number;
    onChange: (val: string) => void;
    placeholder?: string;
    className?: string;
    disabled?: boolean;
    required?: boolean;
    autoFocus?: boolean;
}

export const QuantityInput = ({ 
    value, 
    onChange, 
    placeholder, 
    className, 
    disabled,
    required,
    autoFocus
}: QuantityInputProps) => {
    const [displayValue, setDisplayValue] = useState(value?.toString() || '');

    useEffect(() => {
        setDisplayValue(value?.toString() || '');
    }, [value]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        const allowedControls = ['Backspace', 'Delete', 'Tab', 'Enter', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

        if (allowedControls.includes(e.key) || e.ctrlKey || e.metaKey) return;
        if (/^[0-9]$/.test(e.key)) return;

        const hasDot = displayValue.includes('.');
        const hasSlash = displayValue.includes('/');
        const hasSpace = displayValue.includes(' ');

        // Allow a leading '.' (e.g. ".5") and a '.' after an integer,
        // but only one '.' and never alongside a '/' or space.
        if (e.key === '.') {
            if (!hasDot && !hasSlash && !hasSpace) return;
            e.preventDefault();
            return;
        }

        // Allow '/' for fractions ("1/2") once a digit exists, but only one
        // '/' and never alongside a '.' (decimals) or space (mixed numbers).
        if (e.key === '/') {
            if (!hasSlash && !hasDot && !hasSpace && /\d/.test(displayValue)) return;
            e.preventDefault();
            return;
        }

        // ALLOW SPACES for mixed numbers! (e.g. "1 1/2")
        if (e.key === ' ') {
            if (!hasSpace && !hasDot && !hasSlash && /^\d/.test(displayValue)) return;
            e.preventDefault();
            return;
        }

        e.preventDefault();
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;

        if (isValidQuantityInput(val)) {
            setDisplayValue(val);
            onChange(val);
        }
    };

    return (
        <input
            type="text"
            // 'decimal' hides the '/' key on mobile keyboards; 'text' keeps it reachable.
            inputMode="text"
            value={displayValue}
            onKeyDown={handleKeyDown}
            onChange={handleChange}
            placeholder={placeholder}
            className={className}
            disabled={disabled}
            required={required}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus={autoFocus}
        />
    );
};
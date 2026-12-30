// shadcn/ui New York Button, adapted for a compact, shadow-free shell.
import React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-xs font-medium whitespace-nowrap shadow-none transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-zinc-50 text-zinc-950 hover:bg-zinc-200',
        outline: 'border border-zinc-800 bg-zinc-950 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-50',
        ghost:
          'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-50 aria-[current=page]:bg-zinc-900 aria-[current=page]:text-zinc-50',
      },
      size: { default: 'h-9 px-3', sm: 'h-8 px-2.5', icon: 'size-8' },
    },
    defaultVariants: { variant: 'default', size: 'sm' },
  },
);

export function Button({ className, variant = 'default', size = 'sm', asChild = false, ...props }) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={twMerge(clsx(buttonVariants({ variant, size }), className))}
      {...props}
    />
  );
}

import React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utils';

export interface PageContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  maxWidthClassName?: string;
  animate?: boolean;
}

export const PageContainer = React.forwardRef<HTMLDivElement, PageContainerProps>(
  ({ className, maxWidthClassName = 'max-w-[1400px]', animate = true, children, ...props }, ref) => {
    if (animate) {
      return (
        <motion.div
          ref={ref as any}
          className={cn(
            'mx-auto w-full min-w-0 px-0 sm:px-4 md:px-6 pb-4 sm:pb-5',
            maxWidthClassName,
            className
          )}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
          {...(props as any)}
        >
          {children}
        </motion.div>
      );
    }

    return (
      <div
        ref={ref}
        className={cn(
          'mx-auto w-full min-w-0 px-2 sm:px-4 md:px-6 pb-4 sm:pb-5',
          maxWidthClassName,
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);

PageContainer.displayName = 'PageContainer';

"use client";
import { cn } from "@/lib/utils";
import React, { useState, createContext, useContext } from "react";
import { AnimatePresence, motion } from "motion/react";
import { IconMenu2, IconX } from "@tabler/icons-react";

interface Links {
  label: string;
  href: string;
  icon: React.JSX.Element | React.ReactNode;
  sub?: boolean;
  active?: boolean;
}

interface SidebarContextProps {
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  animate: boolean;
}

const SidebarContext = createContext<SidebarContextProps | undefined>(
  undefined
);

export const useSidebar = () => {
  const context = useContext(SidebarContext);
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider");
  }
  return context;
};

export const SidebarProvider = ({
  children,
  open: openProp,
  setOpen: setOpenProp,
  animate = true,
}: {
  children: React.ReactNode;
  open?: boolean;
  setOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  animate?: boolean;
}) => {
  const [openState, setOpenState] = useState(false);

  const open = openProp !== undefined ? openProp : openState;
  const setOpen = setOpenProp !== undefined ? setOpenProp : setOpenState;

  return (
    <SidebarContext.Provider value={{ open, setOpen, animate: animate }}>
      {children}
    </SidebarContext.Provider>
  );
};

export const Sidebar = ({
  children,
  open,
  setOpen,
  animate,
}: {
  children: React.ReactNode;
  open?: boolean;
  setOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  animate?: boolean;
}) => {
  return (
    <SidebarProvider open={open} setOpen={setOpen} animate={animate}>
      {children}
    </SidebarProvider>
  );
};

export const SidebarBody = (props: React.ComponentProps<typeof motion.div>) => {
  return (
    <>
      <DesktopSidebar {...props} />
      <MobileSidebar {...(props as React.ComponentProps<"div">)} />
    </>
  );
};

export const DesktopSidebar = ({
  className,
  children,
  ...props
}: React.ComponentProps<typeof motion.div>) => {
  const { open, setOpen, animate } = useSidebar();
  return (
    <>
      <motion.div
        className={cn(
          "h-full px-4 py-4 hidden md:sticky md:top-0 md:flex md:h-screen md:flex-col bg-neutral-100 dark:bg-neutral-800 w-[300px] shrink-0",
          className
        )}
        animate={{
          width: animate ? (open ? "300px" : "60px") : "300px",
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        {...props}
      >
        {children}
      </motion.div>
    </>
  );
};

export const MobileSidebar = ({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) => {
  const { open, setOpen } = useSidebar();
  return (
    <>
      <div
        className={cn(
          "flex h-12 w-full flex-row items-center justify-between border-b border-[#233f60] bg-[#102a43] px-4 text-white md:hidden"
        )}
        {...props}
      >
        <span className="flex items-center gap-2 text-sm font-semibold tracking-wide text-white">
          <img src="/assets/radar-icon.png" alt="" aria-hidden="true" className="h-8 w-8 object-contain" />
          智讯雷达
        </span>
        <button
          type="button"
          aria-label={open ? "收起导航" : "打开导航"}
          aria-expanded={open}
          className="flex h-11 w-11 items-center justify-center rounded-xl text-[#bfdbfe] transition-colors hover:bg-white/10"
          onClick={() => setOpen(!open)}
        >
          <IconMenu2 aria-hidden="true" size={22} />
        </button>
        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ x: "-100%", opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: "-100%", opacity: 0 }}
              transition={{
                duration: 0.3,
                ease: "easeInOut",
              }}
              className={cn("fixed inset-0 z-[100] flex h-dvh w-full flex-col justify-between bg-[#102a43] p-6 pt-16 text-white", className)}
            >
              <div
                className="absolute right-4 top-3 z-50"
              >
                <button
                  type="button"
                  aria-label="关闭导航"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-[#bfdbfe] hover:bg-white/10"
                  onClick={() => setOpen(false)}
                >
                  <IconX aria-hidden="true" size={22} />
                </button>
              </div>
              {children}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
};

export const SidebarLink = ({
  link,
  className,
  ...props
}: {
  link: Links;
  className?: string;
  "aria-current"?: "page" | undefined;
}) => {
  const { open, animate } = useSidebar();
  return (
    <a
      href={link.href}
      className={cn(
        "group/sidebar flex items-center justify-start gap-3 py-2",
        className
      )}
      aria-current={link.active ? "page" : undefined}
      {...props}
    >
      {link.icon}

      <motion.span
        animate={{
          display: animate ? (open ? "inline-block" : "none") : "inline-block",
          opacity: animate ? (open ? 1 : 0) : 1,
        }}
        className={cn(
          "inline-block whitespace-pre text-sm text-[#c7d7e8] transition duration-150 group-hover/sidebar:translate-x-1 !m-0 !p-0",
          link.active && "font-medium text-[#bfdbfe]",
        )}
      >
        {link.label}
      </motion.span>
    </a>
  );
};

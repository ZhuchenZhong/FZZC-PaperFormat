import {
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
  type RefObject,
} from "react";

let nativeExit: boolean | undefined;
function supportsNativeExit() {
  if (nativeExit !== undefined) return nativeExit;
  if (
    !CSS.supports("overlay", "auto") ||
    !CSS.supports("transition-behavior", "allow-discrete")
  )
    return (nativeExit = false);
  const probe = document.createElement("div");
  probe.style.cssText =
    "transition: display 1s allow-discrete !important; display: block;";
  document.body.append(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  nativeExit = getComputedStyle(probe).display === "block";
  probe.remove();
  return nativeExit;
}

async function closeDialog(
  element: HTMLDialogElement,
  stillClosed: () => boolean,
) {
  if (!supportsNativeExit()) {
    element.dataset.closing = "";
    const animations = element
      .getAnimations()
      .filter((animation) => animation instanceof CSSTransition);
    if (animations.length) {
      let timeout: ReturnType<typeof setTimeout>;
      await Promise.race([
        Promise.allSettled(animations.map((animation) => animation.finished)),
        new Promise((resolve) => {
          timeout = setTimeout(resolve, 2000);
        }),
      ]);
      clearTimeout(timeout!);
    }
  }
  if (stillClosed() && element.open) element.close();
}

type Props = Omit<
  ComponentPropsWithoutRef<"dialog">,
  "open" | "onClose" | "onCancel"
> & {
  open: boolean;
  onClose: () => void;
  onAfterClose?: () => void;
  dialogRef?: RefObject<HTMLDialogElement | null>;
};

/** Keep the surface mounted so native display/overlay transitions can finish. */
export function AnimatedDialog({
  open,
  onClose,
  onAfterClose,
  dialogRef,
  className,
  children,
  ...props
}: Props) {
  const internal = useRef<HTMLDialogElement>(null);
  const ref = dialogRef || internal;
  const currentOpen = useRef(open);
  currentOpen.current = open;
  useLayoutEffect(() => {
    const element = ref.current!;
    let disposed = false;
    if (open) {
      delete element.dataset.closing;
      if (!element.open) element.showModal();
    } else if (element.open) {
      void closeDialog(element, () => !disposed && !currentOpen.current);
    }
    return () => {
      disposed = true;
    };
  }, [open, ref]);
  return (
    <dialog
      {...props}
      ref={ref}
      className={`animated-dialog ${className || ""}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (!currentOpen.current) onAfterClose?.();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          onClose();
      }}
    >
      {children}
    </dialog>
  );
}

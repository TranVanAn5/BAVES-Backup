import { useEffect, type ReactNode } from "react";

interface PageTransitionProps {
  route: string;
  children: ReactNode;
}

export function PageTransition({ route, children }: PageTransitionProps) {
  useEffect(() => {
    const main = document.getElementById("app-main-scroll");
    if (main) {
      main.scrollTo(0, 0);
    } else {
      window.scrollTo(0, 0);
    }
  }, [route]);

  return (
    <div key={route} className="page-enter">
      {children}
    </div>
  );
}
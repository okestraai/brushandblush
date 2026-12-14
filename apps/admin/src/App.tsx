import { MotionProvider, ToastProvider, TooltipProvider } from '@bb/ui';
import { Console } from './Console';

/** Admin console (M6). Staff sign-in always requires TOTP (ADM-11); areas are role-scoped (ADM-1). */
export function App() {
  return (
    <MotionProvider>
      <TooltipProvider>
        <ToastProvider>
          <Console />
        </ToastProvider>
      </TooltipProvider>
    </MotionProvider>
  );
}

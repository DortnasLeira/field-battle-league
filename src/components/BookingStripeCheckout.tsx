import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmbeddedCheckoutProvider, EmbeddedCheckout } from "@stripe/react-stripe-js";
import { getStripe, getStripeEnvironment } from "@/lib/stripe";
import { createBookingCheckout } from "@/lib/bookings.functions";

interface Props {
  subFieldId: string;
  scheduledAt: string;
  teamId?: string;
  onUnavailable?: () => void;
}

export function BookingStripeCheckout({ subFieldId, scheduledAt, teamId, onUnavailable }: Props) {
  const [error, setError] = useState("");
  const fetchClientSecret = useCallback(async (): Promise<string> => {
    try {
      const secret = await createBookingCheckout({
        data: {
          subFieldId,
          scheduledAt,
          teamId,
          returnUrl: `${window.location.origin}/checkout/return?session_id={CHECKOUT_SESSION_ID}&kind=booking`,
          environment: getStripeEnvironment(),
        },
      });
      if (!secret) throw new Error("Falha ao iniciar checkout");
      return secret;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível iniciar o pagamento.");
      throw cause;
    }
  }, [subFieldId, scheduledAt, teamId]);

  if (error)
    return (
      <div role="alert">
        <p>{error}</p>
        {onUnavailable && <Button onClick={onUnavailable}>Reconsultar horários</Button>}
      </div>
    );
  return (
    <div id="booking-checkout">
      <EmbeddedCheckoutProvider stripe={getStripe()} options={{ fetchClientSecret }}>
        <EmbeddedCheckout />
      </EmbeddedCheckoutProvider>
    </div>
  );
}

import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/complexo_/editar")({
  beforeLoad: () => {
    throw redirect({ to: "/perfil", search: { editar: true }, replace: true });
  },
});

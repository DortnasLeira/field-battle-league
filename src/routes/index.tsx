import { createFileRoute, Navigate } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [{ title: "PeladaPro — Encontrar um campo" }],
  }),
  component: () => <Navigate to="/campos" replace />,
});

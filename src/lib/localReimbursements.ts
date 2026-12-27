export function splitAmount(total: number, count: number, position: number) {
  return Math.floor(total / count) + Number(position < total % count);
}

export type LocalReimbursement = {
  id: string;
  position: number;
  amount: number;
  received: boolean;
};

export async function recordLocalReimbursement(
  bookingId: string,
  playerId: string,
  reimbursement: LocalReimbursement,
): Promise<LocalReimbursement[]> {
  const response = await fetch(`/__local_booking/${bookingId}/reimbursements/${reimbursement.id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, received: !reimbursement.received }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Não foi possível registrar o reembolso.");
  return result.reimbursements;
}

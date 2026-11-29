import React from "react";
import { User } from "../../types";
import { UserAvatar } from "../UserAvatar";

interface BookingPlayer1CardProps {
  label: string;
  playerName: string;
  user?: Partial<User> | null;
  isSelf?: boolean;
  className?: string;
}

export const BookingPlayer1Card: React.FC<BookingPlayer1CardProps> = ({
  label,
  playerName,
  user,
  isSelf = false,
  className = "bg-slate-50 border-slate-200",
}) => {
  const safeName = playerName || "Spieler 1";

  return (
    <div
      className={`flex items-center gap-3 min-h-[48px] px-3 py-2 rounded-xl border font-sans ${className}`}
    >
      <UserAvatar
        user={user || null}
        name={safeName}
        size="sm"
        variant={isSelf ? "green" : "neutral"}
        className="shrink-0"
      />
      <div className="min-w-0 flex-1">
        <span className="block text-[9.5px] font-bold text-slate-400 uppercase tracking-wider leading-tight truncate">
          {label}
        </span>
        <div className="font-bold text-sm text-slate-800 leading-snug truncate mt-0.5">
          {safeName}
        </div>
      </div>
    </div>
  );
};

export default BookingPlayer1Card;

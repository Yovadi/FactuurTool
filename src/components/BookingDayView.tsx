import { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, MoreHorizontal, X } from 'lucide-react';
import {
  DAY_VIEW_END_HOUR,
  DAY_VIEW_START_HOUR,
  assignOverlapLanes,
  bookingTileLayout,
  dayViewHourLabels,
  filterBookingsForDayView,
  formatDayViewDateLabel,
  shouldIgnoreContainerActivation,
  shiftIsoDate,
  showBookingPrimaryActions,
  type DayViewFilter,
} from '../utils/bookingDayView';
import { amsterdamCalendar } from '../utils/amsterdamCalendar';

export type DayViewBookingItem = {
  id: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed';
  booking_type: 'tenant' | 'external';
  notes?: string | null;
  tenants?: { name?: string; company_name?: string } | null;
  external_customers?: { company_name?: string; contact_name?: string } | null;
  office_spaces?: { space_number?: string } | null;
};

type BookingDayViewProps = {
  bookings: DayViewBookingItem[];
  filter: DayViewFilter;
  onFilterChange: (filter: DayViewFilter) => void;
  onAccept: (bookingId: string) => void;
  onReject: (bookingId: string) => void;
  onEdit?: (booking: DayViewBookingItem) => void;
  loggedInTenantId?: string | null;
  initialDate?: string;
};

const PIXELS_PER_HOUR = 72;
/** Visual height of the floating action popover (approx). */
const ACTION_POPOVER_HEIGHT = 52;

function customerLabel(booking: DayViewBookingItem): string {
  if (booking.booking_type === 'external') {
    return booking.external_customers?.company_name || booking.external_customers?.contact_name || 'Externe klant';
  }
  return booking.tenants?.company_name || booking.tenants?.name || 'Huurder';
}

function statusLabel(status: DayViewBookingItem['status']): string {
  switch (status) {
    case 'pending':
      return 'In afwachting';
    case 'confirmed':
      return 'Bevestigd';
    case 'completed':
      return 'Voltooid';
    case 'cancelled':
      return 'Geannuleerd';
    default:
      return status;
  }
}

export function BookingDayView({
  bookings,
  filter,
  onFilterChange,
  onAccept,
  onReject,
  onEdit,
  loggedInTenantId = null,
  initialDate,
}: BookingDayViewProps) {
  const todayIso = amsterdamCalendar().date;
  const [dayIso, setDayIso] = useState(initialDate || todayIso);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const dayBookings = useMemo(
    () => filterBookingsForDayView(bookings, dayIso, filter, todayIso),
    [bookings, dayIso, filter, todayIso],
  );

  const overlapLanes = useMemo(() => assignOverlapLanes(dayBookings), [dayBookings]);

  const hourLabels = dayViewHourLabels(DAY_VIEW_START_HOUR, DAY_VIEW_END_HOUR);
  const timelineHeight = (DAY_VIEW_END_HOUR - DAY_VIEW_START_HOUR) * PIXELS_PER_HOUR;

  const filters: { id: DayViewFilter; label: string }[] = [
    { id: 'upcoming', label: 'Aankomend' },
    { id: 'internal', label: 'Intern' },
    { id: 'external', label: 'Extern' },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-dark-900 rounded-lg border border-dark-700">
      <div className="flex-shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-dark-700 bg-dark-800/80">
        <div className="flex gap-2">
          {filters.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => onFilterChange(chip.id)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                filter === chip.id
                  ? 'bg-gold-600 text-white'
                  : 'bg-dark-700 text-gray-300 hover:bg-dark-600'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setFocusedId(null);
              setDayIso((d) => shiftIsoDate(d, -1));
            }}
            className="p-1.5 rounded-lg bg-dark-700 text-gray-300 hover:bg-dark-600 transition-colors"
            aria-label="Vorige dag"
          >
            <ChevronLeft size={18} />
          </button>
          <div className="min-w-[220px] text-center text-sm font-medium text-gray-100 capitalize">
            {formatDayViewDateLabel(dayIso)}
          </div>
          <button
            type="button"
            onClick={() => {
              setFocusedId(null);
              setDayIso((d) => shiftIsoDate(d, 1));
            }}
            className="p-1.5 rounded-lg bg-dark-700 text-gray-300 hover:bg-dark-600 transition-colors"
            aria-label="Volgende dag"
          >
            <ChevronRight size={18} />
          </button>
          {dayIso !== todayIso && (
            <button
              type="button"
              onClick={() => {
                setFocusedId(null);
                setDayIso(todayIso);
              }}
              className="ml-1 px-2.5 py-1 text-xs rounded-lg border border-dark-600 text-gold-400 hover:bg-dark-700"
            >
              Vandaag
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4">
        <div className="relative flex min-h-full">
          <div className="w-14 flex-shrink-0 relative" style={{ height: timelineHeight }}>
            {hourLabels.map((label, index) => (
              <div
                key={label}
                className="absolute right-2 text-[11px] text-gray-500 -translate-y-1/2"
                style={{ top: index * PIXELS_PER_HOUR }}
              >
                {label}
              </div>
            ))}
          </div>

          <div
            className="relative flex-1 border border-dark-700 rounded-lg bg-dark-950/40"
            style={{ height: timelineHeight }}
            onClick={() => setFocusedId(null)}
          >
            {hourLabels.slice(0, -1).map((label, index) => (
              <div
                key={`line-${label}`}
                className="absolute left-0 right-0 border-t border-dark-700/50"
                style={{ top: index * PIXELS_PER_HOUR }}
              />
            ))}

            {dayBookings.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-500">
                Geen boekingen op deze dag
              </div>
            )}

            {dayBookings.map((booking) => {
              const layout = bookingTileLayout(booking, { pixelsPerHour: PIXELS_PER_HOUR });
              const placement = overlapLanes.get(booking.id) || { lane: 0, laneCount: 1 };
              const focused = focusedId === booking.id;
              const showActions = !loggedInTenantId && showBookingPrimaryActions(booking.status, focused);
              const showEdit = Boolean(onEdit && focused && (booking.status === 'pending' || booking.status === 'confirmed'));
              const isPending = booking.status === 'pending';
              const laneGap = 4;
              const laneWidth = `calc((100% - 1.5rem - ${(placement.laneCount - 1) * laneGap}px) / ${placement.laneCount})`;
              const left = `calc(0.75rem + (${placement.lane} * (${laneWidth} + ${laneGap}px)))`;
              // Keep layout height at duration size so later same-lane tiles stay clickable.
              const tileHeight = Math.max(layout.heightPx - 8, 56);
              const tileTop = layout.topPx + 4;
              const openActionsUp = tileTop + tileHeight + ACTION_POPOVER_HEIGHT > timelineHeight - 4;

              return (
                <div
                  key={booking.id}
                  data-booking-tile={booking.id}
                  data-focused={focused ? 'true' : 'false'}
                  data-lane={placement.lane}
                  data-lane-count={placement.laneCount}
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFocusedId((current) => (current === booking.id ? null : booking.id));
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    if (shouldIgnoreContainerActivation(e.target, e.currentTarget)) return;
                    e.preventDefault();
                    setFocusedId((current) => (current === booking.id ? null : booking.id));
                  }}
                  className={`absolute rounded-lg px-3 py-2 transition-all duration-150 cursor-pointer ${
                    focused
                      ? 'bg-dark-800 border-2 border-gold-500 shadow-lg z-20 overflow-visible'
                      : isPending
                        ? 'bg-dark-800/90 border border-amber-600/50 hover:border-gold-500/60 z-10 overflow-hidden'
                        : 'bg-dark-800/70 border border-dark-600 hover:border-gold-500/40 z-10 overflow-hidden'
                  }`}
                  style={{
                    top: tileTop,
                    height: tileHeight,
                    left,
                    width: laneWidth,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-gray-100">
                        {layout.startLabel}–{layout.endLabel}
                        {booking.office_spaces?.space_number ? (
                          <span className="ml-2 text-gray-400 font-medium">
                            {booking.office_spaces.space_number}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-sm text-gray-200 truncate">
                        {customerLabel(booking)}
                        <span className="text-gray-500"> · </span>
                        <span className={isPending ? 'text-amber-300' : 'text-gray-400'}>
                          {statusLabel(booking.status)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {focused && (showActions || showEdit) && (
                    <div
                      data-booking-actions={booking.id}
                      data-actions-placement={openActionsUp ? 'above' : 'below'}
                      className={`absolute left-0 right-0 z-40 flex flex-wrap items-center gap-2 rounded-lg border border-gold-500/60 bg-dark-800 px-2 py-1.5 shadow-xl ${
                        openActionsUp ? 'bottom-full mb-1' : 'top-full mt-1'
                      }`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {showActions && (
                        <>
                          <button
                            type="button"
                            onClick={() => onAccept(booking.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold-500 text-white text-sm font-medium hover:bg-gold-400 transition-colors"
                          >
                            <Check size={14} />
                            Accepteer
                          </button>
                          <button
                            type="button"
                            onClick={() => onReject(booking.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-dark-700 border border-dark-500 text-gray-200 text-sm font-medium hover:bg-red-700/80 hover:border-red-600 transition-colors"
                          >
                            <X size={14} />
                            Weiger
                          </button>
                        </>
                      )}
                      {showEdit && onEdit && (
                        <button
                          type="button"
                          onClick={() => onEdit(booking)}
                          className="inline-flex items-center justify-center p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-dark-700 transition-colors"
                          title="Meer acties"
                          aria-label="Meer acties"
                        >
                          <MoreHorizontal size={16} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

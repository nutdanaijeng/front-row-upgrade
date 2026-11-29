import type { TicketQueueEntry } from "../core/types";

/** Fixed "now" for the demo so results are reproducible. */
export const SAMPLE_NOW = "2026-12-05T18:00:00+07:00";

const MAIN_SHOW = "2026-12-05T20:00:00+07:00";
const EARLY_SHOW = "2026-12-05T18:30:00+07:00";
const at = (hhmm: string) => `2026-12-05T${hhmm}:00+07:00`;

/**
 * Small dataset that exercises every rule:
 * - E01/E02/E03: one fan group (phone formatting + indirect link through a shared device)
 * - E05/E06: both have an empty device id and must NOT be linked
 * - E08/E09: same phone (+66 format); E08 was already upgraded this round
 * - E10/E11: E11 is linked to a blocked account
 * - E16/E17: same payment account written differently
 * - E07, E12, E13, E14, E18, E19: excluded for different reasons
 * - E15: eligible now, but its show starts at 18:30 (move time forward to see it drop out)
 */
export const SAMPLE_ENTRIES: TicketQueueEntry[] = [
  {
    id: "E01", fanId: "F01", fanName: "Ploy", ticketValue: "3500",
    joinedQueueAt: at("17:10"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 1200, upgradesLast30Days: 0, membership: "regular",
    phoneNumber: "081-234-5678", deviceId: "ploy-iphone-15", paymentAccount: "KBANK-1111-2222",
  },
  {
    id: "E02", fanId: "F02", fanName: "Ploy.P", ticketValue: 3500,
    joinedQueueAt: at("17:15"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 300, upgradesLast30Days: 1, membership: "regular",
    phoneNumber: "081 234 5678", deviceId: "family-ipad", paymentAccount: null,
  },
  {
    id: "E03", fanId: "F03", fanName: "P. Ploy", ticketValue: 3500,
    joinedQueueAt: at("17:20"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 9000, upgradesLast30Days: 0, membership: "regular",
    phoneNumber: null, deviceId: " FAMILY-IPAD ", paymentAccount: "",
  },
  {
    id: "E04", fanId: "F04", fanName: "Arthit", ticketValue: 2500,
    joinedQueueAt: at("15:30"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 150, upgradesLast30Days: 0, membership: "regular",
    phoneNumber: "0899990001", deviceId: "arthit-android", paymentAccount: null,
  },
  {
    id: "E05", fanId: "F05", fanName: "Nok", ticketValue: 6000,
    joinedQueueAt: at("17:30"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 4000, upgradesLast30Days: 2, membership: "vip",
    phoneNumber: "0861112222", deviceId: "", paymentAccount: null,
  },
  {
    id: "E06", fanId: "F06", fanName: "Beam", ticketValue: "4,800",
    joinedQueueAt: at("16:30"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 3000, upgradesLast30Days: 0, membership: "vip",
    phoneNumber: "0865556666", deviceId: "", paymentAccount: null,
  },
  {
    id: "E07", fanId: "F07", fanName: "Mild", ticketValue: 3000,
    joinedQueueAt: at("14:00"), eventStartsAt: MAIN_SHOW, status: "cancelled",
    loyaltyPoints: 5000, membership: "regular", phoneNumber: "0871234000",
  },
  {
    id: "E08", fanId: "F08", fanName: "Ton", ticketValue: 3000,
    joinedQueueAt: at("16:00"), eventStartsAt: MAIN_SHOW, status: "upgraded",
    loyaltyPoints: 2500, upgradesLast30Days: 1, membership: "regular", phoneNumber: "082-333-4444",
  },
  {
    id: "E09", fanId: "F09", fanName: "Ton (2nd account)", ticketValue: 3000,
    joinedQueueAt: at("16:05"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 2500, upgradesLast30Days: 0, membership: "regular", phoneNumber: "+66 82 333 4444",
  },
  {
    id: "E10", fanId: "F10", fanName: "Gun", ticketValue: 2000,
    joinedQueueAt: at("15:00"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 100, membership: "blocked", deviceId: "gun-pixel-8",
  },
  {
    id: "E11", fanId: "F11", fanName: "Gunner", ticketValue: 2000,
    joinedQueueAt: at("15:05"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 100, membership: "regular", deviceId: "gun-pixel-8",
  },
  {
    id: "E12", fanId: "F12", fanName: "Fah", ticketValue: 0,
    joinedQueueAt: at("16:10"), eventStartsAt: MAIN_SHOW, status: "waiting", loyaltyPoints: 700,
  },
  {
    id: "E13", fanId: "F13", fanName: "Kai", ticketValue: "abc",
    joinedQueueAt: at("16:20"), eventStartsAt: MAIN_SHOW, status: "waiting", loyaltyPoints: 50,
  },
  {
    id: "E14", fanId: "F14", fanName: "Mint", ticketValue: -500,
    joinedQueueAt: at("16:25"), eventStartsAt: MAIN_SHOW, status: "waiting",
  },
  {
    id: "E15", fanId: "F15", fanName: "Joe", ticketValue: 3000,
    joinedQueueAt: at("16:40"), eventStartsAt: EARLY_SHOW, status: "waiting",
    loyaltyPoints: 2000, upgradesLast30Days: 0, membership: "regular", phoneNumber: "0841010101",
  },
  {
    id: "E16", fanId: "F16", fanName: "Pim", ticketValue: 15000,
    joinedQueueAt: at("17:55"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 10000, upgradesLast30Days: 0, membership: "regular", paymentAccount: "SCB 9999-0000",
  },
  {
    id: "E17", fanId: "F17", fanName: "Oat", ticketValue: 1500,
    joinedQueueAt: at("17:00"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 400, upgradesLast30Days: 1, membership: "regular", paymentAccount: "scb-9999-0000",
  },
  {
    id: "E18", fanId: "F18", fanName: "Bee", ticketValue: 3000,
    joinedQueueAt: at("15:45"), eventStartsAt: at("17:00"), status: "waiting", loyaltyPoints: 900,
  },
  {
    id: "E19", fanId: "F19", fanName: "Ice", ticketValue: null,
    joinedQueueAt: at("16:15"), eventStartsAt: MAIN_SHOW, status: "waiting", loyaltyPoints: 300,
  },
  {
    id: "E20", fanId: "F20", fanName: "Nan", ticketValue: 1800,
    joinedQueueAt: at("17:40"), eventStartsAt: MAIN_SHOW, status: "waiting",
    loyaltyPoints: 250, membership: "regular", phoneNumber: "-", deviceId: "N/A", paymentAccount: "none",
  },
];

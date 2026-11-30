// backend/routes/attendance.js
const express = require('express');
const Attendance = require('../models/Attendance');
const EventRegistration = require('../models/EventRegistration');
const Event = require('../models/Event');
const { authenticate, requireRole } = require('../middleware/auth');
const router = express.Router();

function executiveEventFilter(account) {
  const filters = [{ createdBy: account.id }];
  if (account.clubId) filters.push({ clubId: account.clubId });
  if (account.club) filters.push({ clubName: account.club });
  return { $or: filters };
}

router.get('/', authenticate, requireRole('executive'), async (req, res) => {
  try {
    const events = await Event.find(executiveEventFilter(req.auth)).select('_id').lean();
    const eventIds = events.map((event) => event._id.toString());
    if (req.query.eventId && !eventIds.includes(req.query.eventId)) {
      return res.status(403).json({ message: 'You do not have access to this event attendance.' });
    }
    const filter = req.query.eventId
      ? { eventId: req.query.eventId }
      : { eventId: { $in: eventIds } };
    const records = await Attendance.find(filter).sort({ timestamp: -1 });
    res.json(records);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

const scanTicket = async (req, res) => {
  try {
    const { eventId, ticketId } = req.body;
    if (typeof eventId !== 'string' || !eventId || typeof ticketId !== 'string' || !ticketId.trim()) {
      return res.status(400).json({ message: 'Event ID and ticket ID are required.' });
    }

    const event = await Event.findById(eventId).select('_id clubId clubName createdBy').lean();
    if (!event) return res.status(404).json({ message: 'Event not found.' });
    const ownsEvent =
      event.createdBy === req.auth.id ||
      (req.auth.clubId && event.clubId === req.auth.clubId) ||
      (req.auth.club && event.clubName === req.auth.club);
    if (!ownsEvent) {
      return res.status(403).json({ message: 'You do not have access to scan tickets for this event.' });
    }

    const registration = await EventRegistration.findOne({
      eventId,
      ticketId: ticketId.trim(),
    });
    if (!registration) {
      return res.status(404).json({ message: 'Ticket is invalid for this event.' });
    }

    const existing = await Attendance.findOne({ eventId, studentId: registration.studentId });
    if (existing) {
      return res.status(409).json({ message: 'Attendance has already been recorded for this ticket.' });
    }

    const newRecord = await Attendance.create({
      eventId: registration.eventId,
      ticketId: registration.ticketId,
      registrationId: registration._id,
      studentId: registration.studentId,
      studentName: registration.studentName,
    });
    res.status(201).json(newRecord);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Attendance has already been recorded for this ticket.' });
    }
    res.status(500).json({ error: err.message });
  }
};

router.post('/scan', authenticate, requireRole('executive'), scanTicket);

module.exports = router;
// Page language decides UI texts and date formats (German pages: lang="de", English pages under /en/: lang="en").
const LANG = document.documentElement.lang?.toLowerCase().startsWith('en') ? 'en' : 'de';
const LOCALE = LANG === 'en' ? 'en-GB' : 'de-DE';
const CONTACT_PATH = LANG === 'en' ? '/en/contact' : '/kontakt';
const I18N = {
    de: {
        menuOpen: 'Menü öffnen',
        menuClose: 'Menü schließen',
        nights: (n) => n + (n === 1 ? ' Nacht' : ' Nächte'),
        overnightStays: (n) => n + (n === 1 ? ' Übernachtung' : ' Übernachtungen'),
        chooseDates: 'Bitte wähle An- und Abreise',
        datesSummary: 'Dein Zeitraum wird hier zusammengefasst.',
        departureAfterArrival: 'Die Abreise muss mindestens einen Tag nach der Anreise liegen.',
        sending: 'Deine Anfrage wird gesendet …',
        sent: 'Vielen Dank! Deine Anfrage ist bei uns angekommen. Wir melden uns per E-Mail bei dir.',
        checkInput: 'Bitte prüfe deine Angaben.',
        fallback: 'Der direkte Versand ist gerade nicht möglich. Dein E-Mail-Programm wird geöffnet: Bitte ergänze den Empfänger, prüfe die Angaben und sende die Anfrage ab.',
        fieldErrors: null,
        tooMany: null,
        mail: { subject: 'Buchungsanfrage – ', name: 'Name: ', email: 'E-Mail: ', house: 'Haus: ', arrival: 'Anreise: ', departure: 'Abreise: ', duration: 'Aufenthaltsdauer: ', guests: 'Personen: ', availability: 'Verfügbarkeit bei H&P: ', message: 'Nachricht: ', noMessage: 'Keine zusätzliche Nachricht' },
        prevImage: 'Vorheriges Bild',
        nextImage: 'Nächstes Bild',
        enlarged: 'Ferienhaus – vergrößertes Bild',
        availabilityError: 'Verfügbarkeitsdaten konnten nicht geladen werden.',
        requestPeriod: 'Zeitraum anfragen',
        clearSelection: 'Auswahl löschen',
        arrivalChosen: (date) => `Anreise: ${date}. Wähle jetzt deinen Abreisetag.`,
        pickArrival: 'Wähle einen freien Tag als Anreise, um deinen Zeitraum anzufragen.',
        bookedBetween: 'Dazwischen ist das Haus belegt, daher neue Anreise gewählt. ',
        stateUnknown: 'Daten nicht verfügbar',
        stateBooked: 'Belegt',
        statePast: 'Vergangenheit',
        stateFree: 'Laut H&P iCal frei',
        stateStart: ', gewählte Anreise',
        stateEnd: ', gewählte Abreise',
        statePossibleEnd: ', als Abreise wählbar',
        dayLabel: (day, month, state) => `${day}. ${month}: ${state}`,
        liveLoaded: (time) => `Live-Daten von H&P geladen${time ? ' · Stand: ' + time : ''}. Freie Tage sind unverbindlich; maßgeblich ist die Buchungsbestätigung von H&P.`,
        liveError: (message) => 'Live-Daten aktuell nicht erreichbar. Bitte Verfügbarkeit direkt bei H&P prüfen. (' + message + ')',
        map: 'Karte'
    },
    en: {
        menuOpen: 'Open menu',
        menuClose: 'Close menu',
        nights: (n) => n + (n === 1 ? ' night' : ' nights'),
        overnightStays: (n) => n + (n === 1 ? ' night' : ' nights'),
        chooseDates: 'Please choose arrival and departure',
        datesSummary: 'Your dates will be summarised here.',
        departureAfterArrival: 'Departure must be at least one day after arrival.',
        sending: 'Sending your enquiry …',
        sent: 'Thank you! We have received your enquiry and will get back to you by e-mail.',
        checkInput: 'Please check your details.',
        fallback: 'Sending directly is not possible right now. Your e-mail program will open: please add the recipient, check the details and send the enquiry.',
        fieldErrors: {
            name: 'Please enter your name (100 characters at most).',
            email: 'Please enter a valid e-mail address.',
            house: 'Please choose a house.',
            arrival: 'Please choose a valid arrival date that is not in the past.',
            departure: 'Departure must be at least one day after arrival.',
            guests: 'Please enter between 1 and 12 guests.',
            message: 'Your message may be 2000 characters at most.'
        },
        tooMany: 'Too many enquiries. Please try again later.',
        mail: { subject: 'Booking enquiry – ', name: 'Name: ', email: 'E-mail: ', house: 'House: ', arrival: 'Arrival: ', departure: 'Departure: ', duration: 'Length of stay: ', guests: 'Guests: ', availability: 'Availability at H&P: ', message: 'Message: ', noMessage: 'No additional message' },
        prevImage: 'Previous image',
        nextImage: 'Next image',
        enlarged: 'Holiday home – enlarged image',
        availabilityError: 'Availability could not be loaded.',
        requestPeriod: 'Enquire about these dates',
        clearSelection: 'Clear selection',
        arrivalChosen: (date) => `Arrival: ${date}. Now choose your departure day.`,
        pickArrival: 'Choose a free day as arrival to enquire about your dates.',
        bookedBetween: 'The house is booked in between, so a new arrival was chosen. ',
        stateUnknown: 'No data available',
        stateBooked: 'Booked',
        statePast: 'Past',
        stateFree: 'Free according to H&P iCal',
        stateStart: ', selected arrival',
        stateEnd: ', selected departure',
        statePossibleEnd: ', can be chosen as departure',
        dayLabel: (day, month, state) => `${day} ${month}: ${state}`,
        liveLoaded: (time) => `Live data from H&P loaded${time ? ' · as of ' + time : ''}. Free days are not binding; the booking confirmation from H&P is what counts.`,
        liveError: (message) => 'Live data is currently unavailable. Please check availability directly at H&P. (' + message + ')',
        map: 'Map'
    }
};
const T = I18N[LANG];

const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.main-navigation');

menuButton?.addEventListener('click', () => {
    const open = menuButton.getAttribute('aria-expanded') === 'true';
    menuButton.setAttribute('aria-expanded', String(!open));
    menuButton.setAttribute('aria-label', open ? T.menuOpen : T.menuClose);
    navigation?.classList.toggle('is-open', !open);
    document.body.classList.toggle('menu-open', !open);
});

navigation?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
        menuButton?.setAttribute('aria-expanded', 'false');
        menuButton?.setAttribute('aria-label', T.menuOpen);
        navigation?.classList.remove('is-open');
        document.body.classList.remove('menu-open');
    });
});

document.querySelectorAll('[data-house-link]').forEach((link) => {
    link.addEventListener('click', () => {
        const house = link.dataset.houseLink;
        const houseSelect = document.querySelector('#house');
        if (houseSelect) {
            houseSelect.value = house;
            houseSelect.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
            try { sessionStorage.setItem('preferredHouse', house); } catch {}
        }
    });
});

const form = document.querySelector('#contactForm');
const formMessage = document.querySelector('#formMessage');
const arrival = document.querySelector('#arrival');
const departure = document.querySelector('#departure');
const guests = document.querySelector('#guests');
const houseSelect = document.querySelector('#house');
const stayDuration = document.querySelector('#stayDuration');
const stayDates = document.querySelector('#stayDates');
const stayNights = document.querySelector('#stayNights');
const checkAvailabilityLink = document.querySelector('#checkAvailabilityLink');

const formatDate = (value) => {
    if (!value) return '';
    return new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' })
        .format(new Date(value + 'T12:00:00'));
};
const getNights = () => {
    if (!arrival?.value || !departure?.value) return 0;
    const startDate = new Date(arrival.value + 'T00:00:00');
    const endDate = new Date(departure.value + 'T00:00:00');
    return Math.round((endDate - startDate) / 86400000);
};
const BOOKING_URLS = {
    'Ferienhaus 141': 'https://etlink.hptouristik.de/?id=1828ce058f3e46a6b617ef0608db5af8',
    'Ferienhaus 136': 'https://etlink.hptouristik.de/?id=62e926f3435840d9977847435863ebc0'
};
const getBookingUrl = () => BOOKING_URLS[houseSelect?.value] || 'https://www.hptouristik.de/schwarzwald/bad-duerrheim/feriendorf-oefingen/';
const updateBookingSummary = () => {
    if (!arrival || !departure) return;
    const nights = getNights();
    const validDates = nights > 0;
    if (stayDuration) stayDuration.textContent = validDates ? T.overnightStays(nights) : T.chooseDates;
    if (stayDates) stayDates.textContent = arrival.value && departure.value && validDates
        ? formatDate(arrival.value) + ' – ' + formatDate(departure.value)
        : T.datesSummary;
    if (stayNights) stayNights.textContent = validDates ? String(nights) : '–';
    if (departure) departure.min = arrival.value || new Date().toISOString().slice(0, 10);
    if (checkAvailabilityLink) checkAvailabilityLink.href = getBookingUrl();
};
if (arrival && departure) {
    const now = new Date();
    const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    arrival.min = today;
    departure.min = today;
    arrival.addEventListener('change', () => {
        if (departure.value && departure.value <= arrival.value) departure.value = '';
        updateBookingSummary();
    });
    departure.addEventListener('change', updateBookingSummary);
}
[guests, houseSelect].forEach((field) => field?.addEventListener('change', updateBookingSummary));
updateBookingSummary();

const openMailDraft = (data, nights) => {
    const bookingUrl = getBookingUrl();
    const m = T.mail;
    const subject = encodeURIComponent(m.subject + data.get('house'));
    const body = encodeURIComponent([
        m.name + data.get('name'),
        m.email + data.get('email'),
        m.house + data.get('house'),
        m.arrival + formatDate(data.get('arrival')),
        m.departure + formatDate(data.get('departure')),
        m.duration + T.nights(nights),
        m.guests + data.get('guests'),
        '',
        m.availability + bookingUrl,
        '',
        m.message + (data.get('message') || m.noMessage)
    ].join('\n'));
    window.location.href = 'mailto:?subject=' + subject + '&body=' + body;
};

const setFormMessage = (text, state = '') => {
    if (!formMessage) return;
    formMessage.textContent = text;
    formMessage.dataset.state = state;
};

form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const nights = getNights();
    if (nights < 1) {
        departure?.setCustomValidity(T.departureAfterArrival);
        departure?.reportValidity();
        departure?.setCustomValidity('');
        return;
    }
    const data = new FormData(form);
    const submitButton = form.querySelector('[type="submit"]');
    submitButton?.setAttribute('disabled', '');
    form.setAttribute('aria-busy', 'true');
    setFormMessage(T.sending);

    let response;
    try {
        response = await fetch('/api/inquiry', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(Object.fromEntries(data))
        });
    } catch {
        response = null;
    } finally {
        submitButton?.removeAttribute('disabled');
        form.removeAttribute('aria-busy');
    }

    if (response?.ok) {
        form.reset();
        updateBookingSummary();
        setFormMessage(T.sent, 'success');
        return;
    }

    const payload = response ? await response.json().catch(() => ({})) : {};
    if (response && (response.status === 400 || response.status === 429)) {
        const localized = response.status === 429 ? T.tooMany : T.fieldErrors?.[payload.field] ?? (T.fieldErrors ? T.checkInput : null);
        setFormMessage(localized || payload.error || T.checkInput, 'error');
        const field = payload.field && form.elements.namedItem(payload.field);
        if (field instanceof HTMLElement) field.focus();
        return;
    }

    // Not configured, unreachable or failed on the server: fall back to the visitor's e-mail program.
    setFormMessage(T.fallback, 'error');
    openMailDraft(data, nights);
});

// Five-second image carousels for the homepage and both house detail pages.
document.querySelectorAll('.house-gallery, .photo-gallery').forEach((gallery) => {
    const slides = [...gallery.querySelectorAll('[data-gallery-image]')];
    if (slides.length < 2) return;

    gallery.classList.add('gallery-carousel');
    let activeIndex = 0;
    let autoplayId;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const previous = document.createElement('button');
    previous.type = 'button';
    previous.className = 'gallery-arrow gallery-arrow-prev';
    previous.setAttribute('aria-label', T.prevImage);
    previous.innerHTML = '<span aria-hidden="true">‹</span>';

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'gallery-arrow gallery-arrow-next';
    next.setAttribute('aria-label', T.nextImage);
    next.innerHTML = '<span aria-hidden="true">›</span>';

    const counter = document.createElement('span');
    counter.className = 'gallery-slide-counter';
    counter.setAttribute('aria-live', 'polite');

    gallery.append(previous, next, counter);

    const showSlide = (index) => {
        activeIndex = (index + slides.length) % slides.length;
        slides.forEach((slide, slideIndex) => {
            const active = slideIndex === activeIndex;
            slide.classList.toggle('is-active', active);
            slide.setAttribute('aria-hidden', String(!active));
            slide.tabIndex = active ? 0 : -1;
        });
        counter.textContent = String(activeIndex + 1).padStart(2, '0') + ' / ' + String(slides.length).padStart(2, '0');
    };

    const stopAutoplay = () => {
        if (autoplayId) window.clearInterval(autoplayId);
        autoplayId = undefined;
    };
    const startAutoplay = () => {
        stopAutoplay();
        if (!prefersReducedMotion) autoplayId = window.setInterval(() => showSlide(activeIndex + 1), 5000);
    };

    previous.addEventListener('click', (event) => {
        event.stopPropagation();
        showSlide(activeIndex - 1);
        startAutoplay();
    });
    next.addEventListener('click', (event) => {
        event.stopPropagation();
        showSlide(activeIndex + 1);
        startAutoplay();
    });

    gallery.addEventListener('pointermove', (event) => {
        const bounds = gallery.getBoundingClientRect();
        const relativeX = (event.clientX - bounds.left) / bounds.width;
        gallery.classList.toggle('show-prev-arrow', relativeX <= 0.1);
        gallery.classList.toggle('show-next-arrow', relativeX >= 0.9);
    });
    gallery.addEventListener('pointerleave', () => {
        gallery.classList.remove('show-prev-arrow', 'show-next-arrow');
    });
    gallery.addEventListener('mouseenter', stopAutoplay);
    gallery.addEventListener('mouseleave', startAutoplay);
    gallery.addEventListener('focusin', stopAutoplay);
    gallery.addEventListener('focusout', (event) => {
        if (!gallery.contains(event.relatedTarget)) startAutoplay();
    });

    slides.forEach((slide) => {
        slide.addEventListener('click', () => {
            const dialog = document.querySelector('#galleryLightbox');
            const image = dialog?.querySelector('img');
            if (!dialog || !image) return;
            const source = slide.dataset.galleryImage;
            image.src = source;
            image.alt = slide.querySelector('img')?.alt || T.enlarged;
            dialog.showModal();
        });
    });

    showSlide(0);
    startAutoplay();
});
const lightbox = document.querySelector('#galleryLightbox');
lightbox?.querySelector('.lightbox-close')?.addEventListener('click', () => lightbox.close());
lightbox?.addEventListener('click', (event) => {
    if (event.target === lightbox) lightbox.close();
});

try {
    const preferred = sessionStorage.getItem('preferredHouse');
    const houseSelect = document.querySelector('#house');
    if (preferred && houseSelect) {
        houseSelect.value = preferred;
        houseSelect.dispatchEvent(new Event('change', { bubbles: true }));
        sessionStorage.removeItem('preferredHouse');
    }
} catch {}

// The availability calendar links here with ?haus=141&anreise=YYYY-MM-DD&abreise=YYYY-MM-DD.
(() => {
    if (!form || !arrival || !departure) return;
    const params = new URLSearchParams(window.location.search);
    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    const requestedArrival = params.get('anreise');
    const requestedDeparture = params.get('abreise');
    const requestedHouse = params.get('haus');

    if (['141', '136'].includes(requestedHouse) && houseSelect) {
        houseSelect.value = 'Ferienhaus ' + requestedHouse;
    }
    if (isoDate.test(requestedArrival || '') && isoDate.test(requestedDeparture || '')
        && requestedArrival >= arrival.min && requestedDeparture > requestedArrival) {
        arrival.value = requestedArrival;
        departure.value = requestedDeparture;
    }
    updateBookingSummary();
})();

const year = new Date().getFullYear();
document.querySelectorAll('#year, [data-year]').forEach((node) => node.textContent = year);


// GSAP motion system: restrained reveals and image parallax.
(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const gsap = window.gsap;
    if (!gsap || reduceMotion) return;

    if (window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);

    const revealSelectors = [
        '.intro-grid', '.feature-strip', '.section-heading', '.house-card',
        '.availability-card', '.location-map', '.contact-intro', '.contact-form',
        '.detail-overview', '.photo-gallery', '.detail-features-grid', '.detail-booking'
    ];
    const revealTargets = revealSelectors.flatMap((selector) => [...document.querySelectorAll(selector)]);
    revealTargets.forEach((element) => {
        gsap.fromTo(element,
            { autoAlpha: 0, y: 34 },
            {
                autoAlpha: 1, y: 0, duration: 0.85, ease: 'power2.out',
                scrollTrigger: window.ScrollTrigger ? { trigger: element, start: 'top 88%', once: true } : undefined
            }
        );
    });

    if (window.ScrollTrigger) {
        const parallax = (selector, yPercent) => {
            const element = document.querySelector(selector);
            if (!element) return;
            gsap.to(element, {
                yPercent, ease: 'none',
                scrollTrigger: { trigger: element.parentElement, start: 'top top', end: 'bottom top', scrub: 0.6 }
            });
        };
        parallax('.hero-image', 18);
        parallax('.statement-image', 14);

        document.querySelectorAll('.detail-hero').forEach((element) => {
            gsap.to(element, {
                '--parallax-y': '9%', ease: 'none',
                scrollTrigger: { trigger: element, start: 'top top', end: 'bottom top', scrub: 0.6 }
            });
        });
    }
})();


// In local development the static Node server runs on :3000 and FastAPI on :8000.
// Production keeps the same-origin API path.
const AVAILABILITY_API_BASE = ['localhost', '127.0.0.1'].includes(window.location.hostname)
    ? 'http://127.0.0.1:8000'
    : '';

// Live availability calendars. iCal URLs stay server-side; the browser only calls our own API.
(() => {
    const now = new Date();
    const availabilityCache = new Map();

    const loadAvailability = async (house) => {
        if (availabilityCache.has(house)) return availabilityCache.get(house);
        const request = fetch(`${AVAILABILITY_API_BASE}/api/availability?house=${encodeURIComponent(house)}`, {
            headers: { Accept: 'application/json' },
            cache: 'no-store'
        }).then(async (response) => {
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload.error || payload.detail || T.availabilityError);
            return payload;
        });
        availabilityCache.set(house, request);
        try {
            return await request;
        } catch (error) {
            availabilityCache.delete(house);
            throw error;
        }
    };

    // Date keys are ISO strings (YYYY-MM-DD); UTC arithmetic avoids DST shifts.
    const shiftDateKey = (key, days) => {
        const date = new Date(key + 'T00:00:00Z');
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().slice(0, 10);
    };
    const nightsBetween = (startKey, endKey) =>
        Math.round((new Date(endKey + 'T00:00:00Z') - new Date(startKey + 'T00:00:00Z')) / 86400000);
    const formatDateKey = (key, options = { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) =>
        new Intl.DateTimeFormat(LOCALE, options).format(new Date(key + 'T12:00:00'));

    document.querySelectorAll('[data-calendar-house]').forEach((card) => {
        const house = card.dataset.calendarHouse;
        let displayedMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        let bookedDates = new Set();
        let dataLoaded = false;
        let arrivalKey = null;
        let departureKey = null;
        let selectionNotice = '';
        let focusKey = null;
        const monthLabel = card.querySelector('[data-calendar-month]');
        const daysContainer = card.querySelector('[data-calendar-days]');
        const status = card.querySelector('[data-calendar-status]');

        // Selection panel: summary text, inquiry link and reset button.
        const selectionPanel = document.createElement('div');
        selectionPanel.className = 'calendar-selection';
        selectionPanel.hidden = true;
        const selectionText = document.createElement('p');
        selectionText.className = 'calendar-selection-text';
        selectionText.setAttribute('aria-live', 'polite');
        selectionText.dataset.calendarSelectionText = '';
        const selectionActions = document.createElement('div');
        selectionActions.className = 'calendar-selection-actions';
        const inquiryLink = document.createElement('a');
        inquiryLink.className = 'button button-dark calendar-inquiry';
        inquiryLink.dataset.calendarInquiry = '';
        inquiryLink.innerHTML = T.requestPeriod + ' <span aria-hidden="true">→</span>';
        inquiryLink.hidden = true;
        const resetButton = document.createElement('button');
        resetButton.type = 'button';
        resetButton.className = 'calendar-reset';
        resetButton.dataset.calendarReset = '';
        resetButton.textContent = T.clearSelection;
        resetButton.hidden = true;
        selectionActions.append(inquiryLink, resetButton);
        selectionPanel.append(selectionText, selectionActions);
        daysContainer.after(selectionPanel);

        const isNightFree = (key) => !bookedDates.has(key);
        const areNightsFree = (startKey, endKey) => {
            for (let key = startKey; key < endKey; key = shiftDateKey(key, 1)) {
                if (!isNightFree(key)) return false;
            }
            return true;
        };

        const updateSelectionPanel = () => {
            selectionPanel.hidden = !dataLoaded;
            resetButton.hidden = !arrivalKey;
            inquiryLink.hidden = !(arrivalKey && departureKey);
            if (arrivalKey && departureKey) {
                const nights = nightsBetween(arrivalKey, departureKey);
                selectionText.textContent = `${formatDateKey(arrivalKey)} – ${formatDateKey(departureKey)} · ${T.nights(nights)}`;
                const params = new URLSearchParams({ haus: house, anreise: arrivalKey, abreise: departureKey });
                inquiryLink.href = `${CONTACT_PATH}?${params}`;
            } else if (arrivalKey) {
                selectionText.textContent = selectionNotice + T.arrivalChosen(formatDateKey(arrivalKey));
                inquiryLink.removeAttribute('href');
            } else {
                selectionText.textContent = T.pickArrival;
                inquiryLink.removeAttribute('href');
            }
        };

        const selectDate = (key) => {
            selectionNotice = '';
            focusKey = key;
            if (!arrivalKey || departureKey || key < arrivalKey) {
                arrivalKey = isNightFree(key) ? key : null;
                departureKey = null;
            } else if (key === arrivalKey) {
                arrivalKey = null;
            } else if (areNightsFree(arrivalKey, key)) {
                departureKey = key;
            } else {
                selectionNotice = T.bookedBetween;
                arrivalKey = isNightFree(key) ? key : null;
            }
            render();
        };

        resetButton.addEventListener('click', () => {
            arrivalKey = null;
            departureKey = null;
            selectionNotice = '';
            render();
            daysContainer.querySelector('button.calendar-day')?.focus();
        });

        const render = () => {
            const year = displayedMonth.getFullYear();
            const month = displayedMonth.getMonth();
            monthLabel.textContent = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' }).format(displayedMonth);
            daysContainer.replaceChildren();
            const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
            const daysInMonth = new Date(year, month + 1, 0).getDate();

            for (let i = 0; i < firstWeekday; i++) {
                const blank = document.createElement('span');
                blank.className = 'calendar-day is-empty';
                blank.setAttribute('aria-hidden', 'true');
                daysContainer.append(blank);
            }

            for (let day = 1; day <= daysInMonth; day++) {
                const date = new Date(year, month, day);
                const key = [year, String(month + 1).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
                const isBooked = bookedDates.has(key);
                const isPast = date < new Date(now.getFullYear(), now.getMonth(), now.getDate());
                // A booked day still works as departure when every night before it is free.
                const isPossibleDeparture = Boolean(arrivalKey && !departureKey && key > arrivalKey && areNightsFree(arrivalKey, key));
                const selectable = dataLoaded && !isPast && (!isBooked || isPossibleDeparture);
                const cell = document.createElement(selectable ? 'button' : 'span');
                cell.className = 'calendar-day ' + (!dataLoaded ? 'is-unknown' : isBooked ? 'is-booked' : isPast ? 'is-past' : 'is-free');
                cell.textContent = String(day);
                let state = !dataLoaded ? T.stateUnknown : isBooked ? T.stateBooked : isPast ? T.statePast : T.stateFree;
                if (selectable) {
                    cell.type = 'button';
                    cell.dataset.date = key;
                    const isStart = key === arrivalKey;
                    const isEnd = key === departureKey;
                    cell.classList.toggle('is-selected-start', isStart);
                    cell.classList.toggle('is-selected-end', isEnd);
                    cell.setAttribute('aria-pressed', String(isStart || isEnd));
                    if (isStart) state += T.stateStart;
                    else if (isEnd) state += T.stateEnd;
                    else if (isPossibleDeparture) state += T.statePossibleEnd;
                    cell.addEventListener('click', () => selectDate(key));
                }
                if (arrivalKey && departureKey && key > arrivalKey && key < departureKey) cell.classList.add('is-in-range');
                cell.setAttribute('aria-label', T.dayLabel(day, monthLabel.textContent, state));
                if (year === now.getFullYear() && month === now.getMonth() && day === now.getDate()) cell.classList.add('is-today');
                daysContainer.append(cell);
            }

            updateSelectionPanel();
            if (focusKey) {
                daysContainer.querySelector(`[data-date="${focusKey}"]`)?.focus();
                focusKey = null;
            }
        };

        const setStatus = (message, state = '') => {
            if (!status) return;
            status.textContent = message;
            status.dataset.state = state;
        };

        card.querySelector('[data-calendar-prev]')?.addEventListener('click', () => {
            displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() - 1, 1);
            render();
        });
        card.querySelector('[data-calendar-next]')?.addEventListener('click', () => {
            displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 1);
            render();
        });

        render();
        loadAvailability(house).then((payload) => {
            bookedDates = new Set(payload.bookedDates || []);
            dataLoaded = true;
            render();
            const fetchedAt = payload.fetchedAt ? new Date(payload.fetchedAt) : null;
            const time = fetchedAt && !Number.isNaN(fetchedAt.getTime())
                ? new Intl.DateTimeFormat(LOCALE, { dateStyle: 'short', timeStyle: 'short' }).format(fetchedAt)
                : '';
            setStatus(T.liveLoaded(time), 'success');
        }).catch((error) => {
            dataLoaded = false;
            render();
            setStatus(T.liveError(error.message), 'error');
        });
    });

    // A detail-page CTA can deep-link to the matching calendar via ?haus=141|136.
    const requestedHouse = new URLSearchParams(window.location.search).get('haus');
    if (['141', '136'].includes(requestedHouse)) {
        const targetCard = document.querySelector(`[data-calendar-house="${requestedHouse}"]`);
        if (targetCard) {
            targetCard.classList.add('is-targeted');
            targetCard.setAttribute('tabindex', '-1');
            requestAnimationFrame(() => {
                const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                targetCard.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
                targetCard.focus({ preventScroll: true });
            });
        }
    }
})();

// Google Maps is only loaded after the visitor asks for it (no IP transfer to Google before).
(() => {
    document.querySelectorAll('.map-consent').forEach((placeholder) => {
        const button = placeholder.querySelector('.map-consent-button');
        if (!button) return;
        button.addEventListener('click', () => {
            const iframe = document.createElement('iframe');
            iframe.src = placeholder.dataset.mapSrc;
            iframe.title = placeholder.dataset.mapTitle || T.map;
            iframe.loading = 'lazy';
            iframe.referrerPolicy = 'no-referrer-when-downgrade';
            placeholder.replaceWith(iframe);
            iframe.focus();
        });
    });
})();

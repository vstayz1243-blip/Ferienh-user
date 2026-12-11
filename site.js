const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.main-navigation');

menuButton?.addEventListener('click', () => {
    const open = menuButton.getAttribute('aria-expanded') === 'true';
    menuButton.setAttribute('aria-expanded', String(!open));
    menuButton.setAttribute('aria-label', open ? 'Menü öffnen' : 'Menü schließen');
    navigation?.classList.toggle('is-open', !open);
    document.body.classList.toggle('menu-open', !open);
});

navigation?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
        menuButton?.setAttribute('aria-expanded', 'false');
        menuButton?.setAttribute('aria-label', 'Menü öffnen');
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
    return new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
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
    if (stayDuration) stayDuration.textContent = validDates ? nights + (nights === 1 ? ' Übernachtung' : ' Übernachtungen') : 'Bitte wähle An- und Abreise';
    if (stayDates) stayDates.textContent = arrival.value && departure.value && validDates
        ? formatDate(arrival.value) + ' – ' + formatDate(departure.value)
        : 'Dein Zeitraum wird hier zusammengefasst.';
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
    const subject = encodeURIComponent('Buchungsanfrage – ' + data.get('house'));
    const body = encodeURIComponent([
        'Name: ' + data.get('name'),
        'E-Mail: ' + data.get('email'),
        'Haus: ' + data.get('house'),
        'Anreise: ' + formatDate(data.get('arrival')),
        'Abreise: ' + formatDate(data.get('departure')),
        'Aufenthaltsdauer: ' + nights + (nights === 1 ? ' Nacht' : ' Nächte'),
        'Personen: ' + data.get('guests'),
        '',
        'Verfügbarkeit bei H&P: ' + bookingUrl,
        '',
        'Nachricht: ' + (data.get('message') || 'Keine zusätzliche Nachricht')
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
        departure?.setCustomValidity('Die Abreise muss mindestens einen Tag nach der Anreise liegen.');
        departure?.reportValidity();
        departure?.setCustomValidity('');
        return;
    }
    const data = new FormData(form);
    const submitButton = form.querySelector('[type="submit"]');
    submitButton?.setAttribute('disabled', '');
    form.setAttribute('aria-busy', 'true');
    setFormMessage('Deine Anfrage wird gesendet …');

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
        setFormMessage('Vielen Dank! Deine Anfrage ist bei uns angekommen. Wir melden uns per E-Mail bei dir.', 'success');
        return;
    }

    const payload = response ? await response.json().catch(() => ({})) : {};
    if (response && (response.status === 400 || response.status === 429)) {
        setFormMessage(payload.error || 'Bitte prüfe deine Angaben.', 'error');
        const field = payload.field && form.elements.namedItem(payload.field);
        if (field instanceof HTMLElement) field.focus();
        return;
    }

    // Not configured, unreachable or failed on the server: fall back to the visitor's e-mail program.
    setFormMessage('Der direkte Versand ist gerade nicht möglich. Dein E-Mail-Programm wird geöffnet: Bitte ergänze den Empfänger, prüfe die Angaben und sende die Anfrage ab.', 'error');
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
    previous.setAttribute('aria-label', 'Vorheriges Bild');
    previous.innerHTML = '<span aria-hidden="true">‹</span>';

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'gallery-arrow gallery-arrow-next';
    next.setAttribute('aria-label', 'Nächstes Bild');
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
            image.alt = slide.querySelector('img')?.alt || 'Ferienhaus – vergrößertes Bild';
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
            if (!response.ok) throw new Error(payload.error || payload.detail || 'Verfügbarkeitsdaten konnten nicht geladen werden.');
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
        new Intl.DateTimeFormat('de-DE', options).format(new Date(key + 'T12:00:00'));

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
        inquiryLink.innerHTML = 'Zeitraum anfragen <span aria-hidden="true">→</span>';
        inquiryLink.hidden = true;
        const resetButton = document.createElement('button');
        resetButton.type = 'button';
        resetButton.className = 'calendar-reset';
        resetButton.dataset.calendarReset = '';
        resetButton.textContent = 'Auswahl löschen';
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
                selectionText.textContent = `${formatDateKey(arrivalKey)} – ${formatDateKey(departureKey)} · ${nights} ${nights === 1 ? 'Nacht' : 'Nächte'}`;
                const params = new URLSearchParams({ haus: house, anreise: arrivalKey, abreise: departureKey });
                inquiryLink.href = `/kontakt?${params}`;
            } else if (arrivalKey) {
                selectionText.textContent = `${selectionNotice}Anreise: ${formatDateKey(arrivalKey)}. Wähle jetzt deinen Abreisetag.`;
                inquiryLink.removeAttribute('href');
            } else {
                selectionText.textContent = 'Wähle einen freien Tag als Anreise, um deinen Zeitraum anzufragen.';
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
                selectionNotice = 'Dazwischen ist das Haus belegt, daher neue Anreise gewählt. ';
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
            monthLabel.textContent = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(displayedMonth);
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
                let state = !dataLoaded ? 'Daten nicht verfügbar' : isBooked ? 'Belegt' : isPast ? 'Vergangenheit' : 'Laut H&P iCal frei';
                if (selectable) {
                    cell.type = 'button';
                    cell.dataset.date = key;
                    const isStart = key === arrivalKey;
                    const isEnd = key === departureKey;
                    cell.classList.toggle('is-selected-start', isStart);
                    cell.classList.toggle('is-selected-end', isEnd);
                    cell.setAttribute('aria-pressed', String(isStart || isEnd));
                    if (isStart) state += ', gewählte Anreise';
                    else if (isEnd) state += ', gewählte Abreise';
                    else if (isPossibleDeparture) state += ', als Abreise wählbar';
                    cell.addEventListener('click', () => selectDate(key));
                }
                if (arrivalKey && departureKey && key > arrivalKey && key < departureKey) cell.classList.add('is-in-range');
                cell.setAttribute('aria-label', `${day}. ${monthLabel.textContent}: ${state}`);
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
                ? new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' }).format(fetchedAt)
                : '';
            setStatus(`Live-Daten von H&P geladen${time ? ' · Stand: ' + time : ''}. Freie Tage sind unverbindlich; maßgeblich ist die Buchungsbestätigung von H&P.`, 'success');
        }).catch((error) => {
            dataLoaded = false;
            render();
            setStatus('Live-Daten aktuell nicht erreichbar. Bitte Verfügbarkeit direkt bei H&P prüfen. (' + error.message + ')', 'error');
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
            iframe.title = placeholder.dataset.mapTitle || 'Karte';
            iframe.loading = 'lazy';
            iframe.referrerPolicy = 'no-referrer-when-downgrade';
            placeholder.replaceWith(iframe);
            iframe.focus();
        });
    });
})();

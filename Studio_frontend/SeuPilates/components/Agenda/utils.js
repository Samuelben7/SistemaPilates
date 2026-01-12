import { STATUS_CONFIG, BACKEND_DIA_MAP } from './constants';

/**
 * Calcula a data da Pascoa (algoritmo de Meeus/Jones/Butcher)
 */
export const calcularPascoa = (ano) => {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
};

/**
 * Retorna lista de feriados de um ano (Nacionais + BA + Feira de Santana)
 */
export const getFeriados = (ano) => {
  const pascoa = calcularPascoa(ano);

  const addDays = (date, days) => {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  };

  const carnaval = addDays(pascoa, -47);
  const sextaSanta = addDays(pascoa, -2);
  const corpusChristi = addDays(pascoa, 60);

  return [
    { data: new Date(ano, 0, 1), nome: 'Confraternizacao Universal' },
    { data: carnaval, nome: 'Carnaval' },
    { data: addDays(carnaval, 1), nome: 'Carnaval' },
    { data: sextaSanta, nome: 'Sexta-feira Santa' },
    { data: new Date(ano, 3, 21), nome: 'Tiradentes' },
    { data: new Date(ano, 4, 1), nome: 'Dia do Trabalhador' },
    { data: corpusChristi, nome: 'Corpus Christi' },
    { data: new Date(ano, 8, 7), nome: 'Independencia do Brasil' },
    { data: new Date(ano, 9, 12), nome: 'Nossa Senhora Aparecida' },
    { data: new Date(ano, 10, 2), nome: 'Finados' },
    { data: new Date(ano, 10, 15), nome: 'Proclamacao da Republica' },
    { data: new Date(ano, 11, 25), nome: 'Natal' },
    { data: new Date(ano, 6, 2), nome: 'Independencia da Bahia' },
    { data: new Date(ano, 8, 18), nome: 'Aniversario de Feira de Santana' },
  ];
};

/**
 * Verifica se uma data e feriado
 */
export const isFeriado = (date) => {
  const ano = date.getFullYear();
  const feriados = getFeriados(ano);
  return feriados.find(f =>
    f.data.getDate() === date.getDate() &&
    f.data.getMonth() === date.getMonth() &&
    f.data.getFullYear() === date.getFullYear()
  );
};

/**
 * Verifica se uma data e hoje
 */
export const isToday = (date) => {
  const today = new Date();
  return date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear();
};

/**
 * Formata horario para exibicao
 */
export const formatTime = (inicio, fim) => {
  const formatHora = (time) => time?.substring(0, 5) || '';
  return `${formatHora(inicio)} - ${formatHora(fim)}`;
};

/**
 * Formata data para API (YYYY-MM-DD)
 */
export const formatDateForAPI = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Retorna cor do status
 */
export const getStatusColor = (status, theme) => {
  const config = STATUS_CONFIG[status];
  return config ? theme[config.colorKey] : theme.textSecondary;
};

/**
 * Retorna sigla do status
 */
export const getSiglaStatus = (status) => {
  const config = STATUS_CONFIG[status];
  return config ? config.sigla : 'A';
};

/**
 * Converte dia da semana do backend para JS
 */
export const backendDiaToJS = (backendDia) => {
  return BACKEND_DIA_MAP[backendDia] ?? backendDia;
};

/**
 * Retorna dias do mes para calendario
 */
export const getDaysInMonth = (date) => {
  const year = date.getFullYear();
  const month = date.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startDay = firstDay.getDay();

  const days = [];

  // Dias do mes anterior
  const prevMonthLastDay = new Date(year, month, 0).getDate();
  for (let i = startDay - 1; i >= 0; i--) {
    days.push({
      day: prevMonthLastDay - i,
      date: new Date(year, month - 1, prevMonthLastDay - i),
      isCurrentMonth: false,
    });
  }

  // Dias do mes atual
  for (let i = 1; i <= daysInMonth; i++) {
    days.push({
      day: i,
      date: new Date(year, month, i),
      isCurrentMonth: true,
    });
  }

  // Dias do proximo mes
  const remainingDays = 42 - days.length;
  for (let i = 1; i <= remainingDays; i++) {
    days.push({
      day: i,
      date: new Date(year, month + 1, i),
      isCurrentMonth: false,
    });
  }

  return days;
};

/**
 * Retorna dias da semana filtrados
 */
export const getWeekDays = (date, diasEstudio = [], filtro = 'estudio') => {
  const startOfWeek = new Date(date);
  const day = startOfWeek.getDay();
  startOfWeek.setDate(startOfWeek.getDate() - day);

  const days = [];
  for (let i = 0; i < 7; i++) {
    const currentDate = new Date(startOfWeek);
    currentDate.setDate(startOfWeek.getDate() + i);
    days.push(currentDate);
  }

  if (filtro === 'estudio' && diasEstudio.length > 0) {
    return days.filter(d => diasEstudio.includes(d.getDay()));
  }

  return days;
};

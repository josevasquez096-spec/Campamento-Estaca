// Configuración pública del sitio (estas claves son públicas por diseño:
// la base de datos solo permite las funciones verificadas del campamento).
window.CAMPAMENTO_CONFIG = {
  supabaseUrl: "https://ewfszddbwmeirqexcplr.supabase.co",
  supabaseKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV3ZnN6ZGRid21laXJxZXhjcGxyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTEzOTg4MzksImV4cCI6MjEwNjk3NDgzOX0.5nia9xFLOV5Gle7ZDnE2ILQ2VKWUzzMRThzswW7z4XM",
  bucket: "campamento-permisos",

  // Inicio del campamento (hora de República Dominicana, UTC-4)
  inicio: "2027-01-04T06:30:00-04:00",

  // Formularios para descargar
  formularioMedico: "docs/formulario-permiso-medico.pdf",
  // Si tienen el formulario de autorización de uso de imagen en PDF, pongan aquí su ruta o enlace.
  formularioImagen: "",

  // Cuenta compartida del panel de líderes (la clave NO va aquí)
  lideresCorreo: "lideres@campamento-estaca.local",

  barrios: ["La Fe", "Cristo Rey", "Los Arroyos", "Piantini", "Bella Vista", "Quisqueya", "La Paz"],
};

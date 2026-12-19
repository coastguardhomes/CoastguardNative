import React, { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import Menu from "../../layouts/Menu";
import { supabase } from "../../lib/supabase";
import { useLanguage } from "../../context/LanguageContext.jsx";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";

const VERSIONES_CONTRATO_ADMITIDAS = new Set([
  "CONTRATO_SERVICIOS_V2_2026-11-06",
  "CONTRATO_SERVICIOS_V3_2026-11-12",
  "CONTRATO_SERVICIOS_V4_2026-11-22",
  "CONTRATO_SERVICIOS_V5_2026-12-19",
  "CONTRATO_SERVICIOS_V6_2026-12-19"
]);

const COLOR_DORADO = "#e0b034";
const FONDO_PRINCIPAL = "#0a0f1a";
const FONDO_TARJETA =
  "linear-gradient(145deg, rgba(255,255,255,0.07), rgba(255,255,255,0.02))";
const BORDE_DORADO = "1px solid rgba(255, 215, 0, 0.3)";
const TEXTO_DORADO = {
  color: COLOR_DORADO,
  textShadow: "0 0 12px rgba(255,215,0,0.5)"
};

const botonEstilo = {
  padding: "12px",
  width: "100%",
  borderRadius: "8px",
  cursor: "pointer",
  marginTop: "10px",
  fontWeight: "600",
  fontSize: "15px",
  border: BORDE_DORADO,
  background: "linear-gradient(135deg, #38bdf8 0%, #1e3a8a 100%)",
  color: "#ffffff",
  boxShadow: "0 4px 15px rgba(56, 189, 248, 0.3)",
  transition: "all 0.2s ease"
};

export default function ClienteContratoVer() {
  const { t } = useLanguage();
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [contrato, setContrato] = useState(null);
  const [cliente, setCliente] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [pagandoStripe, setPagandoStripe] = useState(false);

  const cargarContrato = async () => {
    try {
      const { data: contratoData, error: contratoError } =
        await supabase
          .from("contratos")
          .select("*")
          .eq("id", id)
          .maybeSingle();

      if (contratoError || !contratoData) {
        console.error("Error cargando contrato:", contratoError);
        return;
      }

      setContrato(contratoData);

      if (contratoData.cliente_id) {
        const { data: clienteData } = await supabase
          .from("clientes")
          .select("*")
          .eq("id", contratoData.cliente_id)
          .maybeSingle();

        if (clienteData) setCliente(clienteData);
      }
    } catch (err) {
      console.error("Excepción en contrato:", err);
    }
  };

  // El cliente nunca marca el contrato como pagado.
  // El webhook de Stripe es responsable de actualizar el pago.
  const verificarYActualizarPago = async () => {
    try {
      await cargarContrato();
    } catch (err) {
      console.error("Excepción al comprobar el estado del contrato:", err);
    } finally {
      localStorage.removeItem("contrato_pago_id");

      const queryParams = new URLSearchParams(window.location.search);
      const esRetornoStripe =
        queryParams.get("pagado") === "true" ||
        queryParams.get("result") === "success" ||
        queryParams.get("result") === "cancelled";

      if (esRetornoStripe) {
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname
        );
      }
    }
  };

  useEffect(() => {
    if (id) {
      setCargando(true);
      verificarYActualizarPago().finally(() => setCargando(false));
    }
  }, [id, location.key]);

  useEffect(() => {
    let appStateListener = null;
    let activo = true;

    if (Capacitor.isNativePlatform()) {
      App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) verificarYActualizarPago();
      }).then((listener) => {
        if (activo) appStateListener = listener;
        else listener.remove();
      });
    }

    const handleFocus = () => verificarYActualizarPago();
    window.addEventListener("focus", handleFocus);

    return () => {
      activo = false;
      if (appStateListener) appStateListener.remove();
      window.removeEventListener("focus", handleFocus);
    };
  }, [id]);

  const est = String(contrato?.estado || "").toLowerCase().trim();

  const tieneFirma = Boolean(
    (typeof contrato?.firma_cliente === "string" &&
      contrato.firma_cliente.trim() !== "") ||
    (typeof contrato?.firma_url === "string" &&
      contrato.firma_url.trim() !== "")
  );

  const esFirmado =
    tieneFirma ||
    contrato?.aceptacion_contrato === true ||
    Boolean(contrato?.firmado_en || contrato?.fecha_firma || contrato?.firma) ||
    est === "firmado" ||
    est === "firmado_cliente" ||
    est === "enviado_al_admin" ||
    est === "activo" ||
    est === "completado";

  const yaEnviadoAdmin =
    est === "enviado_al_admin" ||
    est === "activo" ||
    est === "firmado";

  const yaPagado =
    contrato?.pagado === true ||
    est === "activo" ||
    est === "pagado";

  const enviarAlAdmin = async () => {
    if (!esFirmado) {
      alert(
        t("alertaDebesFirmar") ||
          "Debes firmar el contrato antes de enviarlo al administrador."
      );
      return;
    }

    setEnviando(true);

    try {
      // La función de Supabase comprueba la titularidad del contrato
      // y su firma antes de permitir cambiar el estado.
      const { error } = await supabase.rpc(
        "cliente_enviar_contrato_admin",
        { p_contrato_id: Number(id) }
      );

      if (error) {
        alert((t("alertaErrorAdmin") || "Error: ") + error.message);
      } else {
        alert(
          t("alertaContratoEnviado") ||
            "¡Contrato firmado enviado al administrador!"
        );

        await cargarContrato();
      }
    } catch (err) {
      console.error("Error enviando contrato al admin:", err);
      alert("Error al enviar: " + (err.message || "Error desconocido"));
    } finally {
      setEnviando(false);
    }
  };

  const manejarPagoStripe = async () => {
    // La firma debe preceder siempre al pago de la suscripción.
    // El servidor también comprueba esta condición.
    if (!esFirmado) {
      alert("Debes firmar el contrato antes de pagar la suscripción.");
      return;
    }

    // Se utiliza el total fiscal del periodo de facturación guardado.
    const totalFacturacionGuardado = Number(
      contrato?.precio_total_facturacion
    );

    if (
      contrato?.precio_total_facturacion == null ||
      !Number.isFinite(totalFacturacionGuardado) ||
      totalFacturacionGuardado <= 0
    ) {
      alert(
        "Este contrato no tiene un total del periodo de facturación con IVA válido guardado. Contacta con el administrador antes de pagar."
      );
      return;
    }

    if (yaPagado) {
      alert("Este contrato ya figura pagado o activo.");
      return;
    }

    const esV4 = contrato?.version_condiciones === "CONTRATO_SERVICIOS_V4_2026-11-22";
    const esV5 = contrato?.version_condiciones === "CONTRATO_SERVICIOS_V5_2026-12-19";
    const esV6 = contrato?.version_condiciones === "CONTRATO_SERVICIOS_V6_2026-12-19";
    const modalidad = String(contrato?.modalidad || "").toLowerCase();
    const periodicidad = String(contrato?.periodicidad_pago || "").toLowerCase();
    const precioOrdinario = Number(contrato?.precio_sin_descuento);
    const precioGuardado = Number(contrato?.precio);
    const descuentoAnual = Number(contrato?.descuento_anual_pct ?? 0);
    const descuentoCompromiso = Number(contrato?.descuento_compromiso_pct ?? 0);
    const duracion = contrato?.duracion_meses;
    const fechaFin = contrato?.fecha_fin;
    const precioOrdinarioValido = Number.isFinite(precioOrdinario) && precioOrdinario > 0;
    const precioGuardadoValido = Number.isFinite(precioGuardado) && precioGuardado > 0;
    const custodia = modalidad === "custodia_llaves";
    const mantenimiento = ["basico", "standard", "premium"].includes(modalidad);
    const v6Flexible = mantenimiento && periodicidad === "mensual" && contrato?.permanencia_anual === false && descuentoAnual === 0 && duracion == null && fechaFin == null && Math.abs(precioGuardado-precioOrdinario)<=0.02;
    const v6AnualMensual = mantenimiento && periodicidad === "mensual" && contrato?.permanencia_anual === true && descuentoAnual === 10 && Number(duracion) === 12 && Boolean(fechaFin) && Math.abs(precioGuardado-Number((precioOrdinario*0.9).toFixed(2)))<=0.02;
    const v6AnualAnticipado = mantenimiento && periodicidad === "anual" && contrato?.permanencia_anual === true && descuentoAnual === 10 && Number(duracion) === 12 && Boolean(fechaFin) && Math.abs(precioGuardado-precioOrdinario)<=0.02;
    const v6CustodiaMensual = custodia && periodicidad === "mensual" && contrato?.permanencia_anual === false && descuentoAnual === 0 && duracion == null && fechaFin == null && Math.abs(precioGuardado-precioOrdinario)<=0.02;
    const v6CustodiaAnual = custodia && periodicidad === "anual" && contrato?.permanencia_anual === true && descuentoAnual === 0 && Number(duracion) === 12 && Boolean(fechaFin) && Math.abs(precioGuardado-precioOrdinario)<=0.02;
    const esV6Coherente = esV6 && precioOrdinarioValido && precioGuardadoValido && descuentoCompromiso === 0 && (v6Flexible || v6AnualMensual || v6AnualAnticipado || v6CustodiaMensual || v6CustodiaAnual);

    const esV4Coherente = esV4 &&
      String(contrato?.periodicidad_pago || "").toLowerCase() === "mensual" &&
      Number(contrato?.descuento_anual_pct || 0) === 0 &&
      contrato?.precio_sin_descuento != null &&
      (
        (
          contrato?.permanencia_anual === true &&
          Number(contrato?.duracion_meses) === 12 &&
          Boolean(contrato?.fecha_fin) &&
          Number(contrato?.descuento_compromiso_pct) === 10
        ) ||
        (
          contrato?.permanencia_anual === false &&
          contrato?.duracion_meses == null &&
          contrato?.fecha_fin == null &&
          Number(contrato?.descuento_compromiso_pct) === 0
        )
      );

    const esV5Coherente = esV5 &&
      Number(contrato?.descuento_compromiso_pct ?? 0) === 0 &&
      Number.isFinite(Number(contrato?.precio_sin_descuento)) &&
      Number(contrato?.precio_sin_descuento) > 0 &&
      (
        (
          String(contrato?.periodicidad_pago || "").toLowerCase() === "mensual" &&
          contrato?.permanencia_anual === false &&
          Number(contrato?.descuento_anual_pct ?? 0) === 0 &&
          contrato?.duracion_meses == null &&
          contrato?.fecha_fin == null
        ) ||
        (
          String(contrato?.periodicidad_pago || "").toLowerCase() === "anual" &&
          contrato?.permanencia_anual === true &&
          Number(contrato?.descuento_anual_pct ?? 0) === 10 &&
          Number(contrato?.duracion_meses) === 12 &&
          Boolean(contrato?.fecha_fin)
        )
      );

    const aceptacionPagoValida = esV4
      ? esV4Coherente
      : esV5
        ? esV5Coherente && contrato?.renovacion_automatica === true && Boolean(contrato?.renovacion_aceptada_en)
        : esV6
          ? esV6Coherente && contrato?.renovacion_automatica === true && Boolean(contrato?.renovacion_aceptada_en)
          : contrato?.renovacion_automatica === true && Boolean(contrato?.renovacion_aceptada_en) && VERSIONES_CONTRATO_ADMITIDAS.has(String(contrato?.version_condiciones || ""));

    if (!aceptacionPagoValida) {
      alert(
        esV4
          ? "Los datos de la modalidad mensual de este contrato no son coherentes. Contacta con el administrador antes de pagar."
          : esV5
            ? "Los datos de pago mensual o anual del contrato V5 no son coherentes o falta la aceptación de firma. Contacta con el administrador."
            : "Este contrato no tiene registrada la aceptación expresa de las condiciones de renovación aplicables. Debe aceptarse la versión actualizada antes de iniciar una suscripción."
      );
      return;
    }

    setPagandoStripe(true);

    try {
      localStorage.setItem("contrato_pago_id", id);

      const amountInCents = Math.round(
        totalFacturacionGuardado * 100
      );

      const customerEmail =
        cliente?.email || contrato?.cliente_email || "";

      const clientId =
        contrato?.cliente_id || cliente?.id || null;

      const { data, error } = await supabase.functions.invoke(
        "create-checkout-session",
        {
          body: {
            amount: amountInCents,
            customerEmail,
            clientId,
            contractId: Number(id),
            originUrl: window.location.origin
          }
        }
      );

      if (error) {
        let errorMsg = error.message;

        try {
          const body = await error.context?.json();
          if (body?.error) errorMsg = body.error;
        } catch (e) {}

        throw new Error(errorMsg);
      }

      if (data?.url) {
        if (Capacitor.isNativePlatform()) {
          await Browser.open({ url: data.url });
        } else {
          window.location.href = data.url;
        }
      } else {
        throw new Error(
          "No se ha recibido la URL de redirección de Stripe."
        );
      }
    } catch (err) {
      console.error("Error al iniciar pago con Stripe:", err);
      localStorage.removeItem("contrato_pago_id");
      alert("Error de Stripe: " + (err.message || "Error desconocido"));
    } finally {
      setPagandoStripe(false);
    }
  };

  // Abre el PDF almacenado en el bucket privado "contratos".
  const manejarAbrirPDF = async (url) => {
    if (!url || typeof url !== "string" || !url.trim()) {
      alert(
        t("alertaNoPdfAdmin") ||
          "El PDF del contrato aún no está disponible."
      );
      return;
    }

    try {
      const valorPDF = url.trim();
      let urlPDF = valorPDF;

      if (/^https?:\/\//i.test(valorPDF)) {
        let parsedURL;

        try {
          parsedURL = new URL(valorPDF);
        } catch {
          throw new Error("La URL del PDF no es válida.");
        }

        const pathname = parsedURL.pathname;
        const patronesStorage = [
          /\/storage\/v1\/object\/(?:sign|public|authenticated)\/contratos\/(.+)$/,
          /\/storage\/v1\/object\/contratos\/(.+)$/
        ];

        let rutaArchivo = null;

        for (const patron of patronesStorage) {
          const coincidencia = pathname.match(patron);
          if (coincidencia?.[1]) {
            rutaArchivo = coincidencia[1];
            break;
          }
        }

        if (rutaArchivo) {
          rutaArchivo = decodeURIComponent(rutaArchivo.split("?")[0]);

          const { data, error } = await supabase.storage
            .from("contratos")
            .createSignedUrl(rutaArchivo, 3600);

          if (error) throw error;

          if (!data?.signedUrl) {
            throw new Error(
              "Supabase no ha devuelto un enlace temporal para el PDF."
            );
          }

          urlPDF = data.signedUrl;
        }
      } else {
        const rutaArchivo = valorPDF
          .replace(/^\/+/, "")
          .replace(/^contratos\//, "");

        if (!rutaArchivo) {
          throw new Error("La ruta del PDF está vacía.");
        }

        const { data, error } = await supabase.storage
          .from("contratos")
          .createSignedUrl(rutaArchivo, 3600);

        if (error) throw error;

        if (!data?.signedUrl) {
          throw new Error(
            "Supabase no ha devuelto un enlace temporal para el PDF."
          );
        }

        urlPDF = data.signedUrl;
      }

      if (Capacitor.isNativePlatform()) {
        await Browser.open({ url: urlPDF });
      } else {
        const nuevaVentana = window.open(
          urlPDF,
          "_blank",
          "noopener,noreferrer"
        );

        if (!nuevaVentana) window.location.href = urlPDF;
      }
    } catch (err) {
      console.error("Error abriendo el PDF del contrato:", err);
      alert(
        "No se ha podido abrir el PDF del contrato. " +
          (err?.message || "Comprueba tu conexión e inténtalo de nuevo.")
      );
    }
  };

  if (cargando) {
    return (
      <Menu>
        <div
          style={{
            minHeight: "100vh",
            background: FONDO_PRINCIPAL,
            color: COLOR_DORADO,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            fontFamily: "Inter, sans-serif"
          }}
        >
          <h3 style={TEXTO_DORADO}>{t("clienteContratoCargando")}</h3>
        </div>
      </Menu>
    );
  }

  if (!contrato) {
    return (
      <Menu>
        <div
          style={{
            minHeight: "100vh",
            background: FONDO_PRINCIPAL,
            color: "#fff",
            padding: "20px",
            fontFamily: "Inter, sans-serif"
          }}
        >
          <h2 style={TEXTO_DORADO}>
            No se ha podido cargar el contrato.
          </h2>

          <button onClick={() => navigate(-1)} style={botonEstilo}>
            Volver
          </button>
        </div>
      </Menu>
    );
  }

  const precioBase = Number(contrato.precio);
  const ivaGuardado = Number(contrato.iva);
  const totalGuardado = Number(contrato.precio_total);

  const baseFacturacion = Number(contrato.precio_facturacion);
  const ivaFacturacion = Number(contrato.iva_facturacion);
  const totalFacturacion = Number(contrato.precio_total_facturacion);

  const periodicidadPago = String(
    contrato.periodicidad_pago || "mensual"
  ).toLowerCase();

  const esFacturacionAnual = periodicidadPago === "anual";

  const versionContratoAdmitida = VERSIONES_CONTRATO_ADMITIDAS.has(
    String(contrato.version_condiciones || "")
  );

  const esContratoV4 =
    contrato.version_condiciones === "CONTRATO_SERVICIOS_V4_2026-11-22";
  const esContratoV5 =
    contrato.version_condiciones === "CONTRATO_SERVICIOS_V5_2026-12-19";
  const esContratoV6 = contrato.version_condiciones === "CONTRATO_SERVICIOS_V6_2026-12-19";
  const esCustodiaV6 = esContratoV6 && contrato.modalidad === "custodia_llaves";
  const esCompromisoMensualV6 = esContratoV6 && periodicidadPago === "mensual" && contrato.permanencia_anual === true && !esCustodiaV6;
  const esAnualAnticipadoV6 = esContratoV6 && periodicidadPago === "anual";
  const descuentoAnualV6 = Number(contrato.descuento_anual_pct ?? 0);
  const precioOrdinarioV6 = Number(contrato.precio_sin_descuento);

  const esCompromisoAnualV4 =
    esContratoV4 && contrato.permanencia_anual === true;

  const descuentoCompromisoV4 = Number(
    contrato.descuento_compromiso_pct || 0
  );

  const precioOrdinarioV4 = Number(contrato.precio_sin_descuento);

  const modalidadV4Coherente = esContratoV4 &&
    periodicidadPago === "mensual" &&
    Number(contrato.descuento_anual_pct || 0) === 0 &&
    Number.isFinite(precioOrdinarioV4) &&
    precioOrdinarioV4 > 0 &&
    (
      (
        esCompromisoAnualV4 &&
        Number(contrato.duracion_meses) === 12 &&
        Boolean(contrato.fecha_fin) &&
        descuentoCompromisoV4 === 10
      ) ||
      (
        !esCompromisoAnualV4 &&
        contrato.permanencia_anual === false &&
        contrato.duracion_meses == null &&
        contrato.fecha_fin == null &&
        descuentoCompromisoV4 === 0
      )
    );

  const descuentoAnualV5 = Number(contrato.descuento_anual_pct || 0);
  const modalidadV5Coherente = esContratoV5 &&
    Number(contrato.descuento_compromiso_pct || 0) === 0 &&
    Number.isFinite(Number(contrato.precio_sin_descuento)) &&
    Number(contrato.precio_sin_descuento) > 0 &&
    (
      (
        periodicidadPago === "mensual" &&
        contrato.permanencia_anual === false &&
        descuentoAnualV5 === 0 &&
        contrato.duracion_meses == null &&
        contrato.fecha_fin == null
      ) ||
      (
        periodicidadPago === "anual" &&
        contrato.permanencia_anual === true &&
        descuentoAnualV5 === 10 &&
        Number(contrato.duracion_meses) === 12 &&
        Boolean(contrato.fecha_fin)
      )
    );

  const modalidadV6Coherente = esContratoV6 && Number.isFinite(precioOrdinarioV6) && precioOrdinarioV6 > 0 && Number(contrato.descuento_compromiso_pct ?? 0) === 0 && (
    (!esCustodiaV6 && ["basico","standard","premium"].includes(String(contrato.modalidad || "")) && periodicidadPago === "mensual" && contrato.permanencia_anual === false && descuentoAnualV6 === 0 && contrato.duracion_meses == null && contrato.fecha_fin == null && Math.abs(precioBase-precioOrdinarioV6)<=0.02) ||
    (!esCustodiaV6 && ["basico","standard","premium"].includes(String(contrato.modalidad || "")) && periodicidadPago === "mensual" && contrato.permanencia_anual === true && descuentoAnualV6 === 10 && Number(contrato.duracion_meses)===12 && Boolean(contrato.fecha_fin) && Math.abs(precioBase-Number((precioOrdinarioV6*0.9).toFixed(2)))<=0.02) ||
    (!esCustodiaV6 && ["basico","standard","premium"].includes(String(contrato.modalidad || "")) && periodicidadPago === "anual" && contrato.permanencia_anual === true && descuentoAnualV6 === 10 && Number(contrato.duracion_meses)===12 && Boolean(contrato.fecha_fin) && Math.abs(precioBase-precioOrdinarioV6)<=0.02) ||
    (esCustodiaV6 && periodicidadPago === "mensual" && contrato.permanencia_anual === false && descuentoAnualV6 === 0 && contrato.duracion_meses == null && contrato.fecha_fin == null && Math.abs(precioBase-precioOrdinarioV6)<=0.02) ||
    (esCustodiaV6 && periodicidadPago === "anual" && contrato.permanencia_anual === true && descuentoAnualV6 === 0 && Number(contrato.duracion_meses)===12 && Boolean(contrato.fecha_fin) && Math.abs(precioBase-precioOrdinarioV6)<=0.02)
  );
  const puedePagarContrato = esContratoV4 ? modalidadV4Coherente : esContratoV5 ? modalidadV5Coherente && contrato.renovacion_automatica === true && Boolean(contrato.renovacion_aceptada_en) : esContratoV6 ? modalidadV6Coherente && contrato.renovacion_automatica === true && Boolean(contrato.renovacion_aceptada_en) : contrato.renovacion_automatica === true && Boolean(contrato.renovacion_aceptada_en) && versionContratoAdmitida;

  const formatoEuro = (valor) =>
    Number.isFinite(valor) ? `${valor.toFixed(2)} €` : "—";

  return (
    <Menu>
      <div
        style={{
          minHeight: "100vh",
          background: FONDO_PRINCIPAL,
          padding: "20px",
          color: "#fff",
          fontFamily: "Inter, sans-serif",
          paddingBottom: "80px"
        }}
      >
        <h2
          style={{
            textAlign: "center",
            ...TEXTO_DORADO,
            marginBottom: "25px",
            fontSize: "28px",
            fontWeight: "700"
          }}
        >
          {t("clienteContratoTitulo")}
        </h2>

        {/* Datos del Cliente */}
        <div
          style={{
            background: FONDO_TARJETA,
            padding: "20px",
            borderRadius: "14px",
            border: BORDE_DORADO,
            boxShadow: "0 0 15px rgba(255, 215, 0, 0.15)",
            marginBottom: "20px"
          }}
        >
          <h3
            style={{
              ...TEXTO_DORADO,
              marginBottom: "10px",
              fontSize: "20px",
              marginTop: 0
            }}
          >
            {t("clienteContratoDatosCliente")}
          </h3>

          <p style={{ margin: "6px 0" }}>
            <strong>{t("nombre")}:</strong>{" "}
            {cliente?.nombre || contrato?.cliente_nombre || "—"}
          </p>

          <p style={{ margin: "6px 0" }}>
            <strong>{t("direccion")}:</strong>{" "}
            {cliente?.direccion || "—"}
          </p>

          <p style={{ margin: "6px 0" }}>
            <strong>{t("telefono")}:</strong>{" "}
            {cliente?.telefono || "—"}
          </p>
        </div>

        {/* Detalles del Contrato */}
        <div
          style={{
            background: FONDO_TARJETA,
            padding: "25px 20px",
            borderRadius: "14px",
            border: BORDE_DORADO,
            boxShadow: "0 0 15px rgba(255, 215, 0, 0.15)"
          }}
        >
          <h3
            style={{
              ...TEXTO_DORADO,
              marginBottom: "10px",
              fontSize: "20px",
              marginTop: 0
            }}
          >
            {t("clienteContratoDetalles")}
          </h3>

          <p style={{ margin: "6px 0" }}>
            <strong>{t("tipoServicio")}:</strong>{" "}
            {contrato.modalidad === "custodia_llaves"
              ? "Custodia de llaves sin visitas"
              : `${contrato.frecuencia || 30} ${t("dias")}`}
          </p>

          {/* Importes mensuales de referencia guardados. */}
          <div
            style={{
              marginTop: "16px",
              marginBottom: "18px",
              padding: "14px",
              borderRadius: "10px",
              border: "1px solid rgba(224, 176, 52, 0.25)",
              background: "rgba(10, 15, 26, 0.55)"
            }}
          >
            <p style={{ margin: "6px 0" }}>
              <strong>Precio base mensual:</strong>{" "}
              {formatoEuro(precioBase)}
            </p>

            <p style={{ margin: "6px 0" }}>
              <strong>IVA (21%):</strong>{" "}
              {contrato.iva != null
                ? formatoEuro(ivaGuardado)
                : "No registrado"}
            </p>

            <div
              style={{
                borderTop: "1px solid rgba(224, 176, 52, 0.35)",
                marginTop: "12px",
                paddingTop: "12px"
              }}
            >
              <p
                style={{
                  margin: "6px 0",
                  fontSize: "18px",
                  fontWeight: "700",
                  color: COLOR_DORADO
                }}
              >
                Total mensual con IVA:{" "}
                {contrato.precio_total != null
                  ? formatoEuro(totalGuardado)
                  : "No registrado"}
              </p>
            </div>
          </div>

          {!esContratoV4 && !esContratoV6 && esFacturacionAnual && (
            <div
              style={{
                marginTop: "16px",
                marginBottom: "18px",
                padding: "14px",
                borderRadius: "10px",
                border: "1px solid rgba(56,189,248,0.35)",
                background: "rgba(56,189,248,0.08)"
              }}
            >
              <h4 style={{ margin: "0 0 10px", color: "#7dd3fc" }}>
                Importe de la anualidad anticipada
              </h4>

              <p style={{ margin: "6px 0" }}>
                <strong>Base anual con descuento:</strong>{" "}
                {formatoEuro(baseFacturacion)}
              </p>

              <p style={{ margin: "6px 0" }}>
                <strong>IVA de la anualidad:</strong>{" "}
                {formatoEuro(ivaFacturacion)}
              </p>

              <p
                style={{
                  margin: "10px 0 0",
                  paddingTop: "10px",
                  borderTop: "1px solid rgba(56,189,248,0.3)",
                  color: "#7dd3fc",
                  fontSize: "18px",
                  fontWeight: "700"
                }}
              >
                Total a pagar ahora: {formatoEuro(totalFacturacion)}
              </p>

              <p
                style={{
                  margin: "8px 0 0",
                  fontSize: "13px",
                  color: "#cbd5e1"
                }}
              >
                Pago anual anticipado. Descuento aplicado:{" "}
                {Number(contrato.descuento_anual_pct ?? 10)} % antes de IVA.
              </p>
            </div>
          )}

          <p style={{ margin: "6px 0" }}>
            <strong>{t("fechaInicio")}:</strong>{" "}
            {contrato.fecha_inicio || "—"}
          </p>

          {esContratoV6 ? (
            <div style={{ marginTop: "14px", marginBottom: "16px", padding: "14px", borderRadius: "10px", border: "1px solid rgba(56,189,248,0.35)", background: "rgba(56,189,248,0.08)", lineHeight: 1.6 }}>
              <h4 style={{ margin: "0 0 10px", color: "#7dd3fc" }}>Condiciones de pago y duración</h4>
              <p style={{ margin: "6px 0" }}><strong>Modalidad:</strong>{" "}{esCustodiaV6 ? (periodicidadPago === "anual" ? "Custodia de llaves — pago anual anticipado" : "Custodia de llaves — pago mensual") : esAnualAnticipadoV6 ? "Mantenimiento — anual anticipado de 12 meses" : esCompromisoMensualV6 ? "Mantenimiento — compromiso inicial de 12 meses con cobro mensual" : "Mantenimiento — mensual flexible"}</p>
              <p style={{ margin: "6px 0" }}><strong>Precio ordinario mensual sin IVA:</strong>{" "}{formatoEuro(precioOrdinarioV6)}</p>
              <p style={{ margin: "6px 0" }}><strong>Descuento:</strong>{" "}{descuentoAnualV6.toFixed(0)} %</p>
              {esCompromisoMensualV6 ? <>
                <p style={{ margin: "6px 0" }}><strong>Cuota mensual descontada sin IVA:</strong>{" "}{formatoEuro(precioBase)}</p>
                <p style={{ margin: "6px 0" }}><strong>Total mensual con IVA:</strong>{" "}{formatoEuro(totalGuardado)}</p>
                <p style={{ margin: "6px 0" }}><strong>Fin del compromiso inicial:</strong>{" "}{contrato.fecha_fin || "—"}</p>
                <p style={{ margin: "6px 0" }}>Se factura mensualmente durante el compromiso inicial de 12 meses. La renovación y la baja se rigen por las condiciones aceptadas en el contrato.</p>
                <p style={{ margin: "6px 0", fontSize: "13px", color: "#cbd5e1" }}>Cualquier compensación por una baja anticipada solo podrá referirse al descuento efectivamente disfrutado, si está legalmente permitida y debidamente justificada. No se carga automáticamente desde esta pantalla.</p>
              </> : esAnualAnticipadoV6 ? <>
                <p style={{ margin: "6px 0" }}><strong>Base anual de facturación:</strong>{" "}{formatoEuro(baseFacturacion)}</p>
                <p style={{ margin: "6px 0" }}><strong>IVA anual:</strong>{" "}{formatoEuro(ivaFacturacion)}</p>
                <p style={{ margin: "6px 0", fontWeight: "700", color: "#7dd3fc" }}><strong>Total anual a pagar ahora:</strong>{" "}{formatoEuro(totalFacturacion)}</p>
                <p style={{ margin: "6px 0" }}><strong>Fin del período inicial:</strong>{" "}{contrato.fecha_fin || "—"}</p>
                <p style={{ margin: "6px 0" }}>{esCustodiaV6 ? "La custodia se paga por adelantado por períodos de 12 meses, sin descuento." : "El mantenimiento se paga por adelantado por 12 meses, con un descuento del 10% sobre las doce mensualidades antes de IVA."} La renovación es anual; solicita la baja con al menos un mes de preaviso antes de la renovación.</p>
              </> : <>
                <p style={{ margin: "6px 0" }}><strong>Cuota mensual sin IVA:</strong>{" "}{formatoEuro(precioBase)}</p>
                <p style={{ margin: "6px 0" }}><strong>Total mensual con IVA:</strong>{" "}{formatoEuro(totalGuardado)}</p>
                <p style={{ margin: "6px 0" }}>Servicio mensual sin permanencia ni descuento. Puedes solicitar la baja con un mes de preaviso, sin perjuicio de tus derechos legales.</p>
              </>}
            </div>
          ) : esContratoV5 ? (
            <div
              style={{
                marginTop: "14px",
                marginBottom: "16px",
                padding: "14px",
                borderRadius: "10px",
                border: "1px solid rgba(56,189,248,0.35)",
                background: "rgba(56,189,248,0.08)",
                lineHeight: 1.6
              }}
            >
              <h4 style={{ margin: "0 0 10px", color: "#7dd3fc" }}>
                Condiciones de pago
              </h4>

              <p style={{ margin: "6px 0" }}>
                <strong>Modalidad:</strong>{" "}
                {periodicidadPago === "anual"
                  ? "Pago anual anticipado de 12 meses"
                  : "Pago mensual flexible, sin permanencia"}
              </p>

              <p style={{ margin: "6px 0" }}>
                <strong>Precio ordinario mensual sin IVA:</strong>{" "}
                {formatoEuro(Number(contrato.precio_sin_descuento || precioBase))}
              </p>

              <p style={{ margin: "6px 0" }}>
                <strong>Descuento anual:</strong>{" "}
                {descuentoAnualV5.toFixed(0)} %
              </p>

              {periodicidadPago === "anual" ? (
                <>
                  <p style={{ margin: "6px 0" }}>
                    <strong>Base anual con descuento:</strong>{" "}
                    {formatoEuro(baseFacturacion)}
                  </p>
                  <p style={{ margin: "6px 0" }}>
                    <strong>IVA anual:</strong>{" "}
                    {formatoEuro(ivaFacturacion)}
                  </p>
                  <p style={{ margin: "6px 0", fontWeight: "700", color: "#7dd3fc" }}>
                    <strong>Total anual a pagar por adelantado:</strong>{" "}
                    {formatoEuro(totalFacturacion)}
                  </p>
                  <p style={{ margin: "6px 0" }}>
                    <strong>Fin del período pagado:</strong>{" "}
                    {contrato.fecha_fin || "—"}
                  </p>
                  <p style={{ margin: "6px 0" }}>
                    La renovación es anual. Para evitar el siguiente cobro,
                    solicita la baja al menos un mes antes de la renovación.
                    El servicio se mantiene durante el período ya pagado.
                  </p>
                </>
              ) : (
                <p style={{ margin: "6px 0" }}>
                  El servicio se factura mes a mes, sin compromiso mínimo ni
                  descuento anual. Puedes solicitar la baja con un mes de
                  preaviso; el servicio y la cuota correspondiente se
                  mantienen durante ese preaviso.
                </p>
              )}
            </div>
          ) : esContratoV4 ? (
            <div
              style={{
                marginTop: "14px",
                marginBottom: "16px",
                padding: "14px",
                borderRadius: "10px",
                border: "1px solid rgba(56,189,248,0.35)",
                background: "rgba(56,189,248,0.08)",
                lineHeight: 1.6
              }}
            >
              <h4 style={{ margin: "0 0 10px", color: "#7dd3fc" }}>
                Condiciones de tu modalidad mensual
              </h4>

              <p style={{ margin: "6px 0" }}>
                <strong>Modalidad:</strong>{" "}
                {esCompromisoAnualV4
                  ? "Mensual con compromiso inicial de 12 meses"
                  : "Mensual flexible sin permanencia"}
              </p>

              <p style={{ margin: "6px 0" }}>
                <strong>Precio ordinario mensual sin IVA:</strong>{" "}
                {formatoEuro(precioOrdinarioV4)}
              </p>

              <p style={{ margin: "6px 0" }}>
                <strong>Descuento mensual:</strong>{" "}
                {descuentoCompromisoV4.toFixed(0)} %
              </p>

              <p style={{ margin: "6px 0" }}>
                <strong>Precio mensual tras descuento, sin IVA:</strong>{" "}
                {formatoEuro(precioBase)}
              </p>

              <p style={{ margin: "6px 0" }}>
                <strong>Fin del compromiso inicial:</strong>{" "}
                {esCompromisoAnualV4
                  ? contrato.fecha_fin
                  : "No hay fecha de vencimiento"}
              </p>

              <p style={{ margin: "6px 0" }}>
                {esCompromisoAnualV4
                  ? "Al terminar los primeros 12 meses, el servicio continúa mes a mes, sin iniciar otra permanencia anual automática. La baja se solicita con un mes de preaviso."
                  : "El servicio es mensual y flexible, sin permanencia. La baja se solicita con un mes de preaviso."}
              </p>

              <p
                style={{
                  margin: "6px 0 0",
                  fontSize: "13px",
                  color: "#cbd5e1"
                }}
              >
                Cualquier compensación por baja anticipada solo podrá aplicarse
                si tiene fundamento legal, es proporcionada y ha sido
                expresamente informada y aceptada; no se calcula ni cobra
                automáticamente desde esta pantalla.
              </p>
            </div>
          ) : (
            <p style={{ margin: "6px 0" }}>
              <strong>Fin del período inicial / renovación:</strong>{" "}
              {contrato.fecha_fin || "—"}
            </p>
          )}

          {!esContratoV4 && (
            <p style={{ margin: "6px 0" }}>
              <strong>{(esContratoV5 || esContratoV6) && periodicidadPago === "mensual" ? "Renovación automática mensual" : "Renovación automática anual"}:</strong>{" "}
              {contrato.renovacion_automatica === true &&
              contrato.renovacion_aceptada_en
                ? "Aceptada y registrada"
                : "No consta aceptación expresa"}
            </p>
          )}

          {contrato.cancelacion_solicitada_en &&
            contrato.cancelacion_efectiva_en && (
              <div
                style={{
                  marginTop: "12px",
                  marginBottom: "12px",
                  padding: "12px",
                  borderRadius: "10px",
                  border: "1px solid rgba(245,158,11,0.45)",
                  background: "rgba(245,158,11,0.08)",
                  color: "#fbbf24",
                  lineHeight: 1.5
                }}
              >
                <strong>Cancelación programada</strong>

                <p style={{ margin: "6px 0 0" }}>
                  Solicitud:{" "}
                  {new Date(
                    contrato.cancelacion_solicitada_en
                  ).toLocaleString("es-ES")}
                </p>

                <p style={{ margin: "4px 0 0" }}>
                  Fecha efectiva:{" "}
                  {new Date(
                    contrato.cancelacion_efectiva_en
                  ).toLocaleString("es-ES")}
                </p>

                El servicio permanece activo hasta la fecha efectiva.
              </div>
            )}

          <p style={{ margin: "6px 0 16px 0" }}>
            <strong>{t("estado")}:</strong>{" "}
            <span
              style={{
                color: esFirmado ? "#4dff88" : "#ffb84d",
                fontWeight: "bold"
              }}
            >
              {yaPagado
                ? "✅ Activo / Pagado"
                : esFirmado
                ? `✅ ${t("firmado") || "Firmado"}`
                : `⏳ ${t("pendienteFirma") || "Pendiente de firma"}`}
            </span>
          </p>

          <button
            onClick={() => manejarAbrirPDF(contrato?.pdf_url)}
            style={{
              ...botonEstilo,
              background: "rgba(10, 15, 26, 0.8)",
              border: BORDE_DORADO,
              color: COLOR_DORADO
            }}
          >
            📄{" "}
            {esFirmado
              ? t("verContratoFirmadoPdf") || "Ver contrato firmado (PDF)"
              : t("verContratoAntesFirmar") || "Ver contrato antes de firmar"}
          </button>

          {/* No se permite volver a firmar si el contrato ya está firmado. */}
          {!esFirmado && (
            <button
              onClick={() => navigate(`/cliente/firma/${id}`)}
              style={botonEstilo}
            >
              ✍️ {t("firmaDelCliente") || "Firma del Cliente"}
            </button>
          )}

          {!yaPagado &&
            esFirmado &&
            puedePagarContrato &&
            contrato.precio_total_facturacion != null &&
            Number.isFinite(totalFacturacion) &&
            totalFacturacion > 0 && (
              <button
                onClick={manejarPagoStripe}
                disabled={pagandoStripe}
                style={{
                  ...botonEstilo,
                  background:
                    "linear-gradient(135deg, #635bff 0%, #4338ca 100%)",
                  border: "1px solid rgba(99, 91, 255, 0.5)"
                }}
              >
                {pagandoStripe
                  ? "Conectando con Stripe..."
                  : esContratoV4 || !esFacturacionAnual
                  ? `💳 Suscribirse y Pagar (${formatoEuro(
                      totalFacturacion
                    )}/mes, IVA incluido)`
                  : `💳 Pagar anualidad (${formatoEuro(
                      totalFacturacion
                    )}, IVA incluido)`}
              </button>
            )}

          {!yaPagado &&
            esFirmado &&
            !puedePagarContrato &&
            !esContratoV4 && (
              <p
                style={{
                  marginTop: "12px",
                  padding: "12px",
                  borderRadius: "8px",
                  background: "rgba(245,158,11,0.08)",
                  border: "1px solid rgba(245,158,11,0.35)",
                  color: "#fbbf24",
                  lineHeight: 1.5
                }}
              >
                Este contrato todavía no contiene una aceptación expresa de
                la renovación automática anual. Para iniciar una nueva
                suscripción será necesario aceptar las condiciones
                actualizadas mediante un documento o adenda independiente.
              </p>
            )}

          <button
            onClick={enviarAlAdmin}
            disabled={enviando || yaEnviadoAdmin}
            style={{
              ...botonEstilo,
              background: yaEnviadoAdmin
                ? "rgba(255,255,255,0.1)"
                : esFirmado
                ? "linear-gradient(135deg, #4ade80 0%, #166534 100%)"
                : "rgba(255,255,255,0.08)",
              color: yaEnviadoAdmin
                ? "#34d399"
                : esFirmado
                ? "#ffffff"
                : "#888",
              cursor:
                esFirmado && !yaEnviadoAdmin ? "pointer" : "not-allowed"
            }}
          >
            {enviando
              ? "Enviando..."
              : yaEnviadoAdmin
              ? "✅ Enviado al Administrador"
              : "✉️ Enviar al Administrador"}
          </button>
        </div>
      </div>
    </Menu>
  );
}

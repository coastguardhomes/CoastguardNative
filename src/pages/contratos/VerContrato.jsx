
import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import Menu from "../../layouts/Menu";
import { supabase } from "../../lib/supabase";
import { resolverUrlPdfSegura } from "../../lib/urlPdf";

export default function VerContrato() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [contrato, setContrato] = useState(null);
  const [pdfUrl, setPdfUrl] = useState(null);
  const [firmaUrlSegura, setFirmaUrlSegura] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);
  const [generando, setGenerando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    cargarContrato();
  }, [id]);

  const resolverPdfUrl = async (valor) => {
    if (typeof valor !== "string" || !valor.trim()) {
      return null;
    }

    const referencia = valor.trim();

    if (/^data:/i.test(referencia)) {
      return referencia;
    }

    try {
      return await resolverUrlPdfSegura(
        referencia,
        "contratos",
        3600
      );
    } catch (error) {
      console.error(
        "Error resolviendo URL del PDF del contrato:",
        error
      );
      return null;
    }
  };

  const cargarContrato = async () => {
    try {
      setCargando(true);
      setErrorMsg(null);

      const { data, error } = await supabase
        .from("contratos")
        .select("*, clientes(nombre, email), viviendas(direccion)")
        .eq("id", Number(id))
        .single();

      if (error || !data) {
        setErrorMsg("No se encontró el contrato.");
        setContrato(null);
        setPdfUrl(null);
        return;
      }

      setContrato(data);

      if (data.pdf_url) {
        const url = await resolverPdfUrl(data.pdf_url);
        setPdfUrl(url);
      } else {
        setPdfUrl(null);
      }
    } catch (err) {
      console.error("Error cargando contrato:", err);
      setErrorMsg("Error cargando el contrato.");
      setContrato(null);
      setPdfUrl(null);
    } finally {
      setCargando(false);
    }
  };

  const contratoFirmado = Boolean(
    contrato?.aceptacion_contrato === true ||
    contrato?.firma_url ||
    contrato?.firma_cliente ||
    contrato?.firmado_en ||
    contrato?.fecha_firma ||
    ["firmado", "firmado_cliente", "enviado_al_admin", "activo", "completado"].includes(
      String(contrato?.estado || "").toLowerCase().trim()
    )
  );

  const regenerarPDF = async () => {
    if (contratoFirmado && contrato?.pdf_firmado_hash) {
      alert("El PDF firmado está preservado y no se puede regenerar ni sobrescribir.");
      return;
    }

    try {
      setGenerando(true);

      const response = await supabase.functions.invoke("contrato-pdf", {
        body: {
          contrato_id: Number(id),
          contratoId: Number(id),
          id: Number(id),
        },
      });

      if (response.error) {
        console.error("Error desde Edge Function:", response.error);
        alert(
          "Error generando PDF: " +
            JSON.stringify(response.error)
        );
        return;
      }

      /*
       * La Edge Function es la responsable de actualizar pdf_url.
       * No sobrescribimos aquí pdf_url con una URL temporal o data URI.
       */
      await cargarContrato();

      const dataRes = response.data;

      const pdfUrlRaw =
        dataRes?.pdf_url ||
        dataRes?.pdfUrl ||
        dataRes?.url ||
        (typeof dataRes === "string"
          ? (() => {
              try {
                const parsed = JSON.parse(dataRes);
                return (
                  parsed?.pdf_url ||
                  parsed?.pdfUrl ||
                  parsed?.url ||
                  null
                );
              } catch {
                return null;
              }
            })()
          : null);

      if (pdfUrlRaw) {
        const resolved = await resolverPdfUrl(pdfUrlRaw);

        if (resolved) {
          setPdfUrl(resolved);
        }
      }

      alert("¡PDF generado y actualizado con éxito! ✔");
    } catch (e) {
      console.error("Excepción en regenerarPDF:", e);
      alert("Error procesando la solicitud del PDF.");
    } finally {
      setGenerando(false);
    }
  };

  // Pone el contrato a disposición del rol cliente para que pueda firmarlo.
  // No envía ningún correo.
  const enviarAlRolCliente = async () => {
    if (contratoFirmado) {
      alert("Este contrato ya está firmado. No se cambiará su estado a enviado_cliente.");
      return;
    }

    try {
      setEnviando(true);

      const { error } = await supabase
        .from("contratos")
        .update({ estado: "enviado_cliente" })
        .eq("id", Number(id));

      if (error) {
        console.error("Error al actualizar estado:", error);
        alert(
          "Error al poner el contrato disponible para el cliente."
        );
      } else {
        await cargarContrato();

        alert(
          "¡Contrato enviado al rol cliente con éxito! Ya está disponible para su firma en su panel."
        );
      }
    } catch (e) {
      console.error(e);
      alert("Error procesando la solicitud.");
    } finally {
      setEnviando(false);
    }
  };

  const abrirPDF = async () => {
    if (!contrato?.pdf_url) {
      alert("Este contrato aún no tiene PDF generado.");
      return;
    }

    try {
      const url = await resolverPdfUrl(contrato.pdf_url);

      if (!url) {
        alert("No se pudo obtener el acceso seguro al PDF.");
        return;
      }

      window.open(url, "_blank");
    } catch (e) {
      console.error("Error abriendo PDF:", e);
      alert("No se pudo abrir el PDF.");
    }
  };

  const obtenerBadgeEstado = (estado) => {
    const est = String(estado || "").toLowerCase().trim();

    if (est === "cancelado") {
      return {
        texto: "🛑 CANCELADO",
        color: "#f87171",
        bg: "rgba(248, 113, 113, 0.18)",
        border: "rgba(248, 113, 113, 0.5)",
      };
    }

    if (est === "activo") {
      return {
        texto: "✅ ACTIVO",
        color: "#34d399",
        bg: "rgba(52, 211, 153, 0.2)",
        border: "rgba(52, 211, 153, 0.5)",
      };
    }

    if (
      est === "firmado" ||
      est === "firmado_cliente" ||
      est === "completado"
    ) {
      return {
        texto: "✅ FIRMADO",
        color: "#34d399",
        bg: "rgba(52, 211, 153, 0.2)",
        border: "rgba(52, 211, 153, 0.5)",
      };
    }

    if (
      est === "enviado_cliente" ||
      est === "enviado_al_cliente" ||
      est === "enviada"
    ) {
      return {
        texto: "📩 ENVIADO AL CLIENTE",
        color: "#60a5fa",
        bg: "rgba(96, 165, 250, 0.2)",
        border: "rgba(96, 165, 250, 0.5)",
      };
    }

    return {
      texto: "⏳ PENDIENTE",
      color: "#e0b034",
      bg: "rgba(224, 176, 52, 0.2)",
      border: "rgba(224, 176, 52, 0.5)",
    };
  };

  const esContratoV5 =
    contrato?.version_condiciones === "CONTRATO_SERVICIOS_V5_2026-12-19";

  const esContratoV6 =
    contrato?.version_condiciones === "CONTRATO_SERVICIOS_V6_2026-12-19";

  const esCustodiaV6 =
    esContratoV6 && contrato?.modalidad === "custodia_llaves";

  const periodicidadV6 = String(
    contrato?.periodicidad_pago || "mensual"
  );

  const permanenciaV6 = contrato?.permanencia_anual === true;

  const esPagoAnualV5 =
    esContratoV5 && contrato?.periodicidad_pago === "anual";

  const esPagoAnualV6 =
    esContratoV6 && periodicidadV6 === "anual";

  const esMensualCompromisoV6 =
    esContratoV6 &&
    !esCustodiaV6 &&
    periodicidadV6 === "mensual" &&
    permanenciaV6;

  const esMensualFlexibleV6 =
    esContratoV6 &&
    !esCustodiaV6 &&
    periodicidadV6 === "mensual" &&
    !permanenciaV6;

  const esCustodiaMensualV6 =
    esCustodiaV6 && periodicidadV6 === "mensual";

  const esCustodiaAnualV6 =
    esCustodiaV6 && periodicidadV6 === "anual";

  const esModalidadAnualConDescuentoV6 =
    esPagoAnualV6 && !esCustodiaV6;

  const mostrarCondicionesV6 = esContratoV6;

  const firmaUrlOriginal =
    contrato?.firma_cliente || contrato?.firma_url || null;

  // Resolver también la firma si está guardada en Storage.
  useEffect(() => {
    let cancelado = false;

    const resolverFirma = async () => {
      setFirmaUrlSegura(null);

      if (
        typeof firmaUrlOriginal !== "string" ||
        !firmaUrlOriginal.trim()
      ) {
        return;
      }

      const referencia = firmaUrlOriginal.trim();

      if (/^data:/i.test(referencia)) {
        if (!cancelado) {
          setFirmaUrlSegura(referencia);
        }
        return;
      }

      try {
        const url = await resolverUrlPdfSegura(
          referencia,
          "firmas",
          3600
        );

        if (!cancelado) {
          setFirmaUrlSegura(url);
        }
      } catch (error) {
        console.error(
          "Error resolviendo la firma del cliente:",
          error
        );

        if (!cancelado) {
          setFirmaUrlSegura(null);
        }
      }
    };

    resolverFirma();

    return () => {
      cancelado = true;
    };
  }, [firmaUrlOriginal]);

  const obtenerTextoModalidadV6 = () => {
    if (esCustodiaMensualV6) {
      return "Custodia de llaves mensual, sin permanencia ni descuento";
    }

    if (esCustodiaAnualV6) {
      return "Custodia de llaves anual, 12 meses por adelantado y sin descuento";
    }

    if (esMensualCompromisoV6) {
      return "Servicio mensual con compromiso inicial de 12 meses y descuento del 10 %";
    }

    if (esModalidadAnualConDescuentoV6) {
      return "Servicio anual, 12 meses por adelantado y descuento del 10 %";
    }

    if (esMensualFlexibleV6) {
      return "Servicio mensual flexible, sin permanencia ni descuento";
    }

    return "Modalidad no identificada";
  };

  const obtenerFechaFinV6 = () => {
    if (esMensualFlexibleV6 || esCustodiaMensualV6) {
      return "No hay fecha de vencimiento; continúa mes a mes.";
    }

    return String(contrato?.fecha_fin || "—").slice(0, 10);
  };

  return (
    <Menu>
      <div
        style={{
          minHeight: "100vh",
          background: "#0a0f1a",
          padding: "20px",
          color: "#fff",
          boxSizing: "border-box",
        }}
      >
        <button
          onClick={() => navigate(-1)}
          style={{
            padding: "10px 16px",
            background: "rgba(255,255,255,0.1)",
            color: "#fff",
            border: "1px solid rgba(255,255,255,0.2)",
            borderRadius: "8px",
            cursor: "pointer",
            marginBottom: "15px",
            fontWeight: "600",
          }}
        >
          ⬅️ Volver
        </button>

        <h2
          style={{
            textAlign: "center",
            color: "#4db8ff",
            marginBottom: "15px",
            fontSize: "26px",
            fontWeight: "700",
            textShadow: "0 0 8px rgba(0,153,255,0.6)",
          }}
        >
          📄 Contrato Legal Premium #{id}
        </h2>

        {cargando ? (
          <p
            style={{
              textAlign: "center",
              color: "#94a3b8",
            }}
          >
            Cargando contrato...
          </p>
        ) : errorMsg ? (
          <div
            style={{
              textAlign: "center",
              padding: "20px",
              background: "#1a2332",
              borderRadius: "12px",
              border: "1px solid rgba(255,77,77,0.3)",
            }}
          >
            <p
              style={{
                color: "#ff4d4d",
                marginBottom: "10px",
                fontWeight: "600",
              }}
            >
              {errorMsg}
            </p>
          </div>
        ) : (
          <>
            {/* DATOS DEL CONTRATO */}
            <div
              style={{
                background: "rgba(255,255,255,0.05)",
                padding: "20px",
                borderRadius: "14px",
                border: "1px solid rgba(255,255,255,0.1)",
                marginBottom: "20px",
                boxShadow: "0 0 12px rgba(0,153,255,0.2)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "12px",
                }}
              >
                <h3
                  style={{
                    color: "#4db8ff",
                    margin: 0,
                    fontSize: "18px",
                  }}
                >
                  🧾 Información del contrato
                </h3>

                {(() => {
                  const badge = obtenerBadgeEstado(
                    contrato.estado
                  );

                  return (
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: "800",
                        color: badge.color,
                        backgroundColor: badge.bg,
                        border: `1px solid ${badge.border}`,
                        borderRadius: "20px",
                        padding: "4px 10px",
                        textTransform: "uppercase",
                      }}
                    >
                      {badge.texto}
                    </span>
                  );
                })()}
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                  fontSize: "15px",
                }}
              >
                <p>
                  <strong>Cliente:</strong>{" "}
                  {contrato.clientes?.nombre || "Sin cliente"}
                </p>

                <p>
                  <strong>Email:</strong>{" "}
                  {contrato.clientes?.email || "Sin email"}
                </p>

                <p>
                  <strong>Vivienda:</strong>{" "}
                  {contrato.viviendas?.direccion ||
                    "Sin dirección"}
                </p>

                <p>
                  <strong>Modalidad:</strong>{" "}
                  {contrato.modalidad || "N/D"}
                </p>

                <p>
                  <strong>
                    {esPagoAnualV5 || esContratoV6
                      ? "Precio base mensual de referencia:"
                      : "Precio base:"}
                  </strong>{" "}
                  {Number.isFinite(Number(contrato.precio))
                    ? Number(contrato.precio).toFixed(2) + " €/mes"
                    : "No registrado"}
                </p>

                <p>
                  <strong>
                    {esPagoAnualV5 || esContratoV6
                      ? "IVA mensual de referencia:"
                      : "IVA:"}
                  </strong>{" "}
                  {contrato.iva != null && Number.isFinite(Number(contrato.iva))
                    ? Number(contrato.iva).toFixed(2) + " €/mes"
                    : "No registrado"}
                </p>

                <p>
                  <strong>
                    {esPagoAnualV5 || esContratoV6
                      ? "Total mensual de referencia con IVA:"
                      : "Total mensual con IVA:"}
                  </strong>{" "}
                  {contrato.precio_total != null && Number.isFinite(Number(contrato.precio_total))
                    ? Number(contrato.precio_total).toFixed(2) + " €/mes"
                    : "No registrado"}
                </p>

                {esContratoV5 && (
                  <div
                    style={{
                      margin: "12px 0",
                      padding: "12px",
                      borderRadius: "8px",
                      background: "rgba(56,189,248,0.08)",
                      border: "1px solid rgba(56,189,248,0.3)",
                      color: "#dbeafe",
                      lineHeight: 1.65
                    }}
                  >
                    <strong style={{ color: "#38bdf8" }}>
                      Condiciones de pago V5
                    </strong>

                    <p style={{ margin: "7px 0" }}>
                      <strong>Periodicidad:</strong>{" "}
                      {esPagoAnualV5
                        ? "Pago anual anticipado de 12 meses"
                        : "Pago mensual flexible, sin permanencia"}
                    </p>

                    <p style={{ margin: "6px 0" }}>
                      <strong>Descuento anual:</strong>{" "}
                      {Number(contrato.descuento_anual_pct || 0).toFixed(0)}%
                    </p>

                    {esPagoAnualV5 ? (
                      <>
                        <p style={{ margin: "6px 0" }}>
                          <strong>Base anual con descuento:</strong>{" "}
                          {Number(contrato.precio_facturacion || 0).toFixed(2)} €
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          <strong>IVA anual:</strong>{" "}
                          {Number(contrato.iva_facturacion || 0).toFixed(2)} €
                        </p>
                        <p style={{ margin: "6px 0", fontWeight: "700", color: "#7dd3fc" }}>
                          <strong>Total anual a pagar por adelantado:</strong>{" "}
                          {Number(contrato.precio_total_facturacion || 0).toFixed(2)} €
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          <strong>Fin del período pagado:</strong>{" "}
                          {String(contrato.fecha_fin || "—").slice(0, 10)}
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          La anualidad se renueva automáticamente. Para evitar
                          el siguiente cobro, la baja debe solicitarse al
                          menos un mes antes de la renovación.
                        </p>
                      </>
                    ) : (
                      <p style={{ margin: "6px 0" }}>
                        Se factura mes a mes, sin compromiso mínimo ni
                        descuento anual. La baja se solicita con un mes de
                        preaviso.
                      </p>
                    )}
                  </div>
                )}

                {mostrarCondicionesV6 && (
                  <div
                    style={{
                      margin: "12px 0",
                      padding: "12px",
                      borderRadius: "8px",
                      background: "rgba(56,189,248,0.08)",
                      border: "1px solid rgba(56,189,248,0.3)",
                      color: "#dbeafe",
                      lineHeight: 1.65
                    }}
                  >
                    <strong style={{ color: "#38bdf8" }}>
                      Condiciones de contratación V6
                    </strong>

                    <p style={{ margin: "7px 0" }}>
                      <strong>Modalidad:</strong>{" "}
                      {obtenerTextoModalidadV6()}
                    </p>

                    <p style={{ margin: "6px 0" }}>
                      <strong>Periodicidad de pago:</strong>{" "}
                      {periodicidadV6 === "anual"
                        ? "Anual anticipada"
                        : "Mensual"}
                    </p>

                    <p style={{ margin: "6px 0" }}>
                      <strong>Duración inicial:</strong>{" "}
                      {permanenciaV6 || periodicidadV6 === "anual"
                        ? "12 meses"
                        : "Mes a mes, sin permanencia"}
                    </p>

                    <p style={{ margin: "6px 0" }}>
                      <strong>Precio ordinario mensual antes de descuento:</strong>{" "}
                      {Number.isFinite(Number(contrato.precio_sin_descuento))
                        ? Number(contrato.precio_sin_descuento).toFixed(2) + " €"
                        : "No registrado"}
                    </p>

                    <p style={{ margin: "6px 0" }}>
                      <strong>Descuento aplicado:</strong>{" "}
                      {esCustodiaV6 || esMensualFlexibleV6
                        ? "0 %"
                        : Number(contrato.descuento_anual_pct || 0).toFixed(0) + " %"}
                    </p>

                    {esMensualCompromisoV6 && (
                      <>
                        <p style={{ margin: "6px 0" }}>
                          Se factura mensualmente durante el compromiso inicial
                          de 12 meses. Se aplica el descuento del 10 % sobre
                          la cuota ordinaria antes de IVA.
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          <strong>Fin del período inicial:</strong>{" "}
                          {String(contrato.fecha_fin || "—").slice(0, 10)}
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          La renovación se realiza por períodos sucesivos de
                          12 meses, con facturación mensual y las condiciones
                          de descuento indicadas en el contrato.
                        </p>
                      </>
                    )}

                    {esModalidadAnualConDescuentoV6 && (
                      <>
                        <p style={{ margin: "6px 0" }}>
                          <strong>Base anual con descuento:</strong>{" "}
                          {Number(contrato.precio_facturacion || 0).toFixed(2)} €
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          <strong>IVA anual:</strong>{" "}
                          {Number(contrato.iva_facturacion || 0).toFixed(2)} €
                        </p>
                        <p style={{ margin: "6px 0", fontWeight: "700", color: "#7dd3fc" }}>
                          <strong>Total anual a pagar por adelantado:</strong>{" "}
                          {Number(contrato.precio_total_facturacion || 0).toFixed(2)} €
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          <strong>Fin del período pagado:</strong>{" "}
                          {String(contrato.fecha_fin || "—").slice(0, 10)}
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          La renovación se realiza por períodos sucesivos de
                          12 meses, con pago anual anticipado y el descuento
                          indicado en el contrato.
                        </p>
                      </>
                    )}

                    {esCustodiaAnualV6 && (
                      <>
                        <p style={{ margin: "6px 0" }}>
                          <strong>Total anual a pagar por adelantado:</strong>{" "}
                          {Number(contrato.precio_total_facturacion || 0).toFixed(2)} €
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          <strong>Fin del período pagado:</strong>{" "}
                          {String(contrato.fecha_fin || "—").slice(0, 10)}
                        </p>
                        <p style={{ margin: "6px 0" }}>
                          La custodia se renueva por períodos sucesivos de
                          12 meses mediante pago anual anticipado, sin descuento.
                        </p>
                      </>
                    )}

                    {esMensualFlexibleV6 && (
                      <p style={{ margin: "6px 0" }}>
                        Se factura mes a mes, sin compromiso mínimo ni
                        descuento. La baja puede solicitarse con un mes
                        de preaviso.
                      </p>
                    )}

                    {esCustodiaMensualV6 && (
                      <p style={{ margin: "6px 0" }}>
                        Se factura mes a mes, sin permanencia mínima ni
                        descuento. La baja puede solicitarse con un mes
                        de preaviso.
                      </p>
                    )}

                    <p style={{ margin: "6px 0" }}>
                      <strong>Condiciones de cancelación:</strong>{" "}
                      Se aplican las condiciones aceptadas en el contrato,
                      respetando en todo caso los derechos legales del cliente.
                    </p>
                  </div>
                )}

                {contrato.modalidad === "custodia_llaves" ? (
                  <p>
                    <strong>Frecuencia:</strong> No aplica (custodia de llaves)
                  </p>
                ) : (
                  <p>
                    <strong>Frecuencia:</strong>{" "}
                    {contrato.frecuencia
                      ? "Cada " + contrato.frecuencia + " días"
                      : "No registrada"}
                  </p>
                )}

                <p>
                  <strong>
                    {esContratoV6
                      ? (periodicidadV6 === "anual"
                          ? "Renovación automática anual:"
                          : "Renovación automática mensual:")
                      : esContratoV5 && !esPagoAnualV5
                        ? "Renovación automática mensual:"
                        : "Renovación automática anual:"}
                  </strong>{" "}
                  {contrato.renovacion_automatica === true && contrato.renovacion_aceptada_en
                    ? "Aceptada y registrada"
                    : "No consta aceptación expresa"}
                </p>

                {contrato.cancelacion_solicitada_en && contrato.cancelacion_efectiva_en && (
                  <div style={{
                    marginTop: "8px",
                    padding: "10px",
                    borderRadius: "8px",
                    background: "rgba(245,158,11,0.12)",
                    border: "1px solid rgba(245,158,11,0.4)",
                    color: "#fbbf24"
                  }}>
                    <strong>Cancelación programada</strong>
                    <p style={{ margin: "6px 0 0" }}>
                      Solicitud: {new Date(contrato.cancelacion_solicitada_en).toLocaleString("es-ES")}
                    </p>
                    <p style={{ margin: "4px 0 0" }}>
                      Fecha efectiva: {new Date(contrato.cancelacion_efectiva_en).toLocaleString("es-ES")}
                    </p>
                    El contrato permanece activo hasta esa fecha.
                  </div>
                )}

                <p>
                  <strong>Inicio:</strong>{" "}
                  {String(
                    contrato.fecha_inicio || ""
                  ).slice(0, 10)}
                </p>

                <p>
                  <strong>Fin del período inicial / renovación:</strong>{" "}
                  {esContratoV6
                    ? obtenerFechaFinV6()
                    : esContratoV5 && !esPagoAnualV5
                      ? "No hay fecha de vencimiento; continúa mes a mes."
                      : String(contrato.fecha_fin || "—").slice(0, 10)}
                </p>

                {/* PREVISUALIZACIÓN DE LA FIRMA EN EL PANEL ADMIN */}
                {firmaUrlOriginal ? (
                  <div
                    style={{
                      marginTop: "12px",
                      padding: "10px",
                      background: "rgba(255,255,255,0.08)",
                      borderRadius: "10px",
                    }}
                  >
                    <p
                      style={{
                        margin: "0 0 8px 0",
                        color: "#34d399",
                        fontWeight: "bold",
                      }}
                    >
                      ✍️ Firma del Cliente Registrada:
                    </p>

                    {firmaUrlSegura ? (
                      <img
                        src={firmaUrlSegura}
                        alt="Firma cliente"
                        style={{
                          maxHeight: "80px",
                          maxWidth: "100%",
                          background: "#fff",
                          padding: "4px",
                          borderRadius: "6px",
                        }}
                      />
                    ) : (
                      <p
                        style={{
                          color: "#fbbf24",
                          fontSize: "13px",
                        }}
                      >
                        No se ha podido cargar la imagen de la firma.
                      </p>
                    )}
                  </div>
                ) : (
                  <p
                    style={{
                      color: "#e0b034",
                      marginTop: "8px",
                    }}
                  >
                    ⚠️ Pendiente de firma del cliente.
                  </p>
                )}
              </div>
            </div>

            {/* BOTONES */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                marginBottom: "20px",
              }}
            >
              {(!contratoFirmado || !contrato.pdf_firmado_hash) && (
                <button
                  onClick={regenerarPDF}
                  disabled={generando}
                  style={{
                    padding: "12px",
                    background: "#22c55e",
                    color: "#fff",
                    borderRadius: "10px",
                    border: "none",
                    fontWeight: "700",
                    cursor: "pointer",
                    opacity: generando ? 0.6 : 1,
                    boxShadow:
                      "0 0 10px rgba(34,197,94,0.3)",
                  }}
                >
                  {generando
                    ? "⌛ Procesando PDF..."
                    : "📄 Regenerar / Actualizar PDF con Firma"}
                </button>
              )}

              {!contratoFirmado && (
                <button
                  onClick={enviarAlRolCliente}
                  disabled={enviando}
                  style={{
                    padding: "12px",
                    background: "#4db8ff",
                    color: "#000",
                    borderRadius: "10px",
                    border: "none",
                    fontWeight: "700",
                    cursor: "pointer",
                    opacity: enviando ? 0.6 : 1,
                    boxShadow:
                      "0 0 10px rgba(0,153,255,0.4)",
                  }}
                >
                  {enviando
                    ? "⌛ Actualizando..."
                    : "📩 Enviar contrato al rol cliente"}
                </button>
              )}

              <button
                onClick={abrirPDF}
                style={{
                  padding: "12px",
                  background: "rgba(255,255,255,0.15)",
                  color: "#fff",
                  borderRadius: "10px",
                  border: "1px solid rgba(255,255,255,0.3)",
                  fontWeight: "700",
                  cursor: "pointer",
                }}
              >
                🔎 Abrir PDF en nueva pestaña
              </button>
            </div>

            {/* VISOR PDF */}
            {pdfUrl ? (
              <div
                style={{
                  width: "100%",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                }}
              >
                <iframe
                  src={pdfUrl}
                  title={`Contrato ${id}`}
                  style={{
                    width: "100%",
                    maxWidth: "800px",
                    height: "80vh",
                    border: "none",
                    borderRadius: 12,
                    background: "#ffffff",
                    boxShadow:
                      "0 6px 20px rgba(0,0,0,0.35)",
                  }}
                  sandbox="allow-same-origin allow-scripts allow-popups allow-forms"
                />
              </div>
            ) : (
              <p
                style={{
                  textAlign: "center",
                  color: "#ff4d4d",
                  fontWeight: "600",
                }}
              >
                Este contrato aún no tiene PDF generado. Usa el botón verde para generarlo.
              </p>
            )}
          </>
        )}
      </div>
    </Menu>
  );
}

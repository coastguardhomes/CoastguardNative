
import React, { useState, useEffect } from "react";
import Menu from "../../layouts/Menu";
import { supabase } from "../../lib/supabase";
import { useParams, useNavigate } from "react-router-dom";

export default function EditarContrato() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    fecha_inicio: "",
    precio: "",
    notas: "",
    frecuencia: "",
    tecnico_id: "",
    modalidad: "",
  });

  const [tecnicos, setTecnicos] = useState([]);
  const [mensaje, setMensaje] = useState("");
  const [procesando, setProcesando] = useState(false);
  const [contratoFirmado, setContratoFirmado] = useState(false);
  const [cargandoContrato, setCargandoContrato] = useState(true);

  const [datosContrato, setDatosContrato] = useState({
    version_condiciones: "",
    permanencia_anual: null,
    periodicidad_pago: "",
    descuento_anual_pct: 0,
    descuento_compromiso_pct: 0,
    duracion_meses: null,
    fecha_fin: null,
    precio_sin_descuento: null,
  });

  const modalidades = [
    {
      id: "basico",
      nombre: "Básico",
      precio: 39,
      frecuencia: 30,
    },
    {
      id: "standard",
      nombre: "Standard",
      precio: 59,
      frecuencia: 30,
    },
    {
      id: "premium",
      nombre: "Premium",
      precio: 79,
      frecuencia: 30,
    },
    {
      id: "custodia_llaves",
      nombre: "Custodia de llaves",
      precio: 15,
      frecuencia: null,
    },
  ];

  function calcularFechaFin(fechaInicio, meses = 12) {
    if (!fechaInicio) return null;

    const partes = fechaInicio.split("-").map(Number);

    if (
      partes.length !== 3 ||
      partes.some((numero) => !Number.isFinite(numero))
    ) {
      return null;
    }

    const [anio, mes, dia] = partes;

    if (
      anio < 1 ||
      mes < 1 ||
      mes > 12 ||
      dia < 1 ||
      dia > new Date(anio, mes, 0).getDate()
    ) {
      return null;
    }

    const indiceMes = mes - 1 + meses;
    const anioFinal = anio + Math.floor(indiceMes / 12);
    const mesFinal = indiceMes % 12;
    const ultimoDia = new Date(
      anioFinal,
      mesFinal + 1,
      0
    ).getDate();

    const diaFinal = Math.min(dia, ultimoDia);

    return `${anioFinal}-${String(mesFinal + 1).padStart(2, "0")}-${String(diaFinal).padStart(2, "0")}`;
  }

  const esContratoV6 =
    datosContrato.version_condiciones ===
    "CONTRATO_SERVICIOS_V6_2026-12-19";

  const esCustodia = form.modalidad === "custodia_llaves";

  const esContratoV6ConPermanencia =
    esContratoV6 && datosContrato.permanencia_anual === true;

  useEffect(() => {
    cargarContrato();
    cargarTecnicos();
  }, [id]);

  async function cargarContrato() {
    setCargandoContrato(true);
    setMensaje("");

    const { data, error } = await supabase
      .from("contratos")
      .select(
        "fecha_inicio, fecha_fin, duracion_meses, precio, precio_sin_descuento, notas, frecuencia, tecnico_id, modalidad, estado, firma_url, firma_cliente, firma, firmado_en, fecha_firma, aceptacion_contrato, version_condiciones, permanencia_anual, periodicidad_pago, descuento_anual_pct, descuento_compromiso_pct"
      )
      .eq("id", id)
      .single();

    if (error) {
      console.error("Error cargando contrato:", error);
      setMensaje("Error cargando contrato");
      setCargandoContrato(false);
      return;
    }

    if (data) {
      const estado = String(data.estado || "").toLowerCase().trim();

      const firmado = Boolean(
        data.aceptacion_contrato === true ||
        data.firma_url ||
        data.firma_cliente ||
        data.firma ||
        data.firmado_en ||
        data.fecha_firma ||
        [
          "firmado",
          "firmado_cliente",
          "enviado_al_admin",
          "activo",
          "completado",
        ].includes(estado)
      );

      setContratoFirmado(firmado);

      if (firmado) {
        setMensaje(
          "Este contrato ya está firmado. Sus condiciones y evidencias están protegidas. No edites este documento: cualquier cambio debe formalizarse mediante una adenda con aceptación separada."
        );
      }

      setDatosContrato({
        version_condiciones: data.version_condiciones || "",
        permanencia_anual: data.permanencia_anual,
        periodicidad_pago: data.periodicidad_pago || "",
        descuento_anual_pct: Number(data.descuento_anual_pct || 0),
        descuento_compromiso_pct: Number(
          data.descuento_compromiso_pct || 0
        ),
        duracion_meses: data.duracion_meses ?? null,
        fecha_fin: data.fecha_fin || null,
        precio_sin_descuento: data.precio_sin_descuento ?? null,
      });

      setForm({
        fecha_inicio: data.fecha_inicio || "",
        precio: data.precio ?? "",
        notas: data.notas || "",
        frecuencia:
          data.modalidad === "custodia_llaves"
            ? ""
            : data.frecuencia ?? "",
        tecnico_id: data.tecnico_id || "",
        modalidad: data.modalidad || "",
      });
    }

    setCargandoContrato(false);
  }

  async function cargarTecnicos() {
    const { data, error } = await supabase
      .from("tecnicos")
      .select("id, nombre");

    if (error) {
      console.error("Error cargando técnicos:", error);
    }

    setTecnicos(data || []);
  }

  function seleccionarModalidad(modalidadId) {
    if (esContratoV6) return;

    const modalidadSeleccionada = modalidades.find(
      (modalidad) => modalidad.id === modalidadId
    );

    setForm((prev) => ({
      ...prev,
      modalidad: modalidadId,
      precio: modalidadSeleccionada
        ? modalidadSeleccionada.precio
        : prev.precio,
      frecuencia:
        modalidadId === "custodia_llaves"
          ? ""
          : modalidadSeleccionada
            ? modalidadSeleccionada.frecuencia
            : prev.frecuencia,
    }));
  }

  async function guardarCambios() {
    if (procesando) return;

    if (contratoFirmado) {
      setMensaje(
        "No se pueden modificar directamente las condiciones de un contrato firmado. Debe formalizarse una adenda independiente y aceptada por el cliente."
      );
      return;
    }

    setMensaje("");

    if (!form.fecha_inicio) {
      setMensaje("La fecha de inicio es obligatoria");
      return;
    }

    if (!form.tecnico_id) {
      setMensaje("Selecciona un técnico");
      return;
    }

    const esCustodiaActual = form.modalidad === "custodia_llaves";

    if (!form.modalidad) {
      setMensaje("No se ha podido identificar la modalidad del contrato");
      return;
    }

    let fechaFin;
    let duracionMeses;

    if (esContratoV6) {
      // En V6 no se modifican las condiciones económicas.
      // Solo se recalcula la fecha final cuando existe permanencia.
      if (esContratoV6ConPermanencia) {
        fechaFin = calcularFechaFin(form.fecha_inicio, 12);
        duracionMeses = 12;

        if (!fechaFin) {
          setMensaje("No se pudo calcular la fecha final del contrato");
          return;
        }
      } else {
        fechaFin = null;
        duracionMeses = null;
      }
    } else {
      const precio = Number(form.precio);

      if (
        form.precio === "" ||
        !Number.isFinite(precio) ||
        precio <= 0
      ) {
        setMensaje("Introduce un precio válido");
        return;
      }

      if (
        !esCustodiaActual &&
        (
          form.frecuencia === "" ||
          !Number.isFinite(Number(form.frecuencia)) ||
          Number(form.frecuencia) <= 0
        )
      ) {
        setMensaje(
          "Indica una frecuencia de visitas válida para esta modalidad"
        );
        return;
      }

      fechaFin = calcularFechaFin(form.fecha_inicio, 12);
      duracionMeses = 12;

      if (!fechaFin) {
        setMensaje("No se pudo calcular la fecha final del contrato");
        return;
      }
    }

    setProcesando(true);

    try {
      const actualizacion = {
        fecha_inicio: form.fecha_inicio,
        fecha_fin: fechaFin,
        duracion_meses: duracionMeses,
        notas: form.notas,
        tecnico_id: String(form.tecnico_id),
      };

      if (!esContratoV6) {
        actualizacion.precio = Number(form.precio);
        actualizacion.frecuencia = esCustodiaActual
          ? null
          : Number(form.frecuencia);
        actualizacion.modalidad = form.modalidad;
      }

      const { error } = await supabase
        .from("contratos")
        .update(actualizacion)
        .eq("id", id);

      if (error) {
        console.error("Error guardando contrato:", error);
        setMensaje("Error guardando cambios");
        return;
      }

      const contratoId = Number(id);

      // Regenerar el PDF mediante la función desplegada.
      try {
        const { data: pdfData, error: pdfError } =
          await supabase.functions.invoke("contrato-pdf", {
            body: {
              contratoId,
              contrato_id: contratoId,
              id: contratoId,
            },
          });

        if (pdfError) {
          console.error("Error regenerando PDF:", pdfError);
        } else {
          console.log("PDF regenerado correctamente:", pdfData);
        }
      } catch (errorPDF) {
        console.error("Error regenerando PDF:", errorPDF);
      }

      // La custodia de llaves no incluye visitas ni inspecciones.
      if (!esCustodiaActual) {
        try {
          const { error: inspeccionesError } =
            await supabase.functions.invoke(
              "crear_inspecciones_programadas",
              {
                body: {
                  contratoId,
                },
              }
            );

          if (inspeccionesError) {
            console.error(
              "Error regenerando inspecciones:",
              inspeccionesError
            );
          }
        } catch (errorInspecciones) {
          console.error(
            "Error regenerando inspecciones:",
            errorInspecciones
          );
        }
      }

      // Mantener el envío de correo existente.
      try {
        const { error: emailError } =
          await supabase.functions.invoke("enviar-email", {
            body: {
              contratoId,
            },
          });

        if (emailError) {
          console.error("Error enviando email:", emailError);
        }
      } catch (errorEmail) {
        console.error("Error enviando email:", errorEmail);
      }

      navigate("/contratos");
    } catch (error) {
      console.error("Error inesperado guardando contrato:", error);
      setMensaje(
        "Se produjo un error inesperado al guardar el contrato"
      );
    } finally {
      setProcesando(false);
    }
  }

  const inputStyle = {
    padding: "12px",
    width: "100%",
    marginBottom: "15px",
    borderRadius: "10px",
    border: "1px solid rgba(255,255,255,0.2)",
    background: "rgba(255,255,255,0.08)",
    color: "#fff",
    boxSizing: "border-box",
  };

  const controlesBloqueados =
    contratoFirmado || cargandoContrato || procesando;

  return (
    <Menu>
      <div
        style={{
          padding: "20px",
          background: "#0a0f1a",
          minHeight: "100vh",
          color: "#fff",
          fontFamily: "Inter, sans-serif",
          boxSizing: "border-box",
        }}
      >
        <h1
          style={{
            color: "#4db8ff",
            marginBottom: "25px",
            fontSize: "28px",
            fontWeight: "700",
            textShadow: "0 0 8px rgba(0,153,255,0.6)",
          }}
        >
          Editar Contrato #{id}
        </h1>

        {cargandoContrato && (
          <p style={{ color: "#9fb3c8", marginBottom: "14px" }}>
            Comprobando el estado y la firma del contrato...
          </p>
        )}

        {mensaje && (
          <p
            role="status"
            style={{
              marginBottom: "15px",
              color: "#4db8ff",
              fontWeight: "600",
            }}
          >
            {mensaje}
          </p>
        )}

        <div
          style={{
            background: "rgba(255,255,255,0.05)",
            padding: "20px",
            borderRadius: "14px",
            border: "1px solid rgba(255,255,255,0.1)",
            boxShadow: "0 0 12px rgba(0,153,255,0.2)",
          }}
        >
          {contratoFirmado && (
            <div
              role="alert"
              style={{
                padding: "14px",
                marginBottom: "18px",
                borderRadius: "10px",
                background: "rgba(245,158,11,0.1)",
                border: "1px solid rgba(245,158,11,0.45)",
                color: "#fbbf24",
                lineHeight: 1.6,
              }}
            >
              <strong>Contrato firmado: edición bloqueada.</strong>
              <p style={{ margin: "8px 0 0" }}>
                El documento firmado y sus condiciones originales deben
                conservarse. Para cambiar precio, modalidad, fechas o
                servicios se necesita una adenda con aceptación separada.
                Esta pantalla no crea adendas.
              </p>
            </div>
          )}

          {esContratoV6 && (
            <div
              role="note"
              style={{
                padding: "14px",
                marginBottom: "18px",
                borderRadius: "10px",
                background: "rgba(77,184,255,0.08)",
                border: "1px solid rgba(77,184,255,0.3)",
                color: "#b8dfff",
                lineHeight: 1.6,
              }}
            >
              <strong>Contrato V6: condiciones económicas protegidas.</strong>
              <p style={{ margin: "8px 0 0" }}>
                Esta pantalla permite modificar datos operativos, como
                fechas, notas y técnico responsable. No permite cambiar la
                modalidad, el precio, la periodicidad ni los descuentos.
                Para modificar las condiciones económicas será necesaria
                una nueva aceptación del cliente mediante el procedimiento
                correspondiente.
              </p>
              <p style={{ margin: "8px 0 0" }}>
                Modalidad: {form.modalidad || "No identificada"}
                <br />
                Facturación: {datosContrato.periodicidad_pago || "No indicada"}
                <br />
                Permanencia anual:{" "}
                {datosContrato.permanencia_anual === true
                  ? "Sí"
                  : "No"}
                <br />
                Descuento anual: {datosContrato.descuento_anual_pct} %
                <br />
                Descuento por compromiso:{" "}
                {datosContrato.descuento_compromiso_pct} %
              </p>
            </div>
          )}

          <label>Modalidad:</label>

          <select
            value={form.modalidad || ""}
            disabled={
              controlesBloqueados || esContratoV6
            }
            onChange={(e) => seleccionarModalidad(e.target.value)}
            style={inputStyle}
          >
            <option value="">Selecciona modalidad</option>

            {modalidades.map((modalidad) => (
              <option key={modalidad.id} value={modalidad.id}>
                {modalidad.nombre} — {modalidad.precio}€
              </option>
            ))}
          </select>

          <label>Fecha de inicio:</label>

          <input
            type="date"
            disabled={controlesBloqueados}
            value={form.fecha_inicio || ""}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                fecha_inicio: e.target.value,
              }))
            }
            style={inputStyle}
          />

          {esContratoV6 ? (
            <div
              style={{
                padding: "12px",
                marginBottom: "18px",
                borderRadius: "8px",
                background: "rgba(77,184,255,0.08)",
                border: "1px solid rgba(77,184,255,0.25)",
                color: "#b8dfff",
                lineHeight: "1.6",
                fontSize: "14px",
              }}
            >
              {esContratoV6ConPermanencia ? (
                <>
                  Este contrato tiene una permanencia inicial de 12 meses.
                  La fecha final se calcula a partir de la fecha de inicio.
                  <br />
                  Fecha final registrada:{" "}
                  {datosContrato.fecha_fin || "Pendiente de cálculo"}
                </>
              ) : (
                <>
                  Este contrato no tiene permanencia anual. No se asignará
                  una fecha de finalización por permanencia.
                </>
              )}
            </div>
          ) : (
            <div
              style={{
                padding: "12px",
                marginBottom: "18px",
                borderRadius: "8px",
                background: "rgba(77,184,255,0.08)",
                border: "1px solid rgba(77,184,255,0.25)",
                color: "#b8dfff",
                lineHeight: "1.6",
                fontSize: "14px",
              }}
            >
              El contrato tiene un período inicial de 12 meses, con pagos
              mensuales y renovación automática por períodos sucesivos de
              12 meses si no se solicita la cancelación. El cliente puede
              cancelar en cualquier momento con un mes de preaviso y sin
              penalización por permanencia anual.
            </div>
          )}

          <label>
            {esContratoV6
              ? "Precio registrado (€):"
              : "Precio base (€):"}
          </label>

          <input
            type="number"
            disabled={controlesBloqueados || esContratoV6}
            min="0.01"
            step="0.01"
            value={form.precio ?? ""}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                precio: e.target.value,
              }))
            }
            style={inputStyle}
          />

          {esContratoV6 && (
            <p
              style={{
                marginTop: "-8px",
                marginBottom: "18px",
                color: "#9fb3c8",
                fontSize: "13px",
                lineHeight: "1.5",
              }}
            >
              El precio está bloqueado para evitar que una edición
              administrativa altere la cuota aceptada por el cliente.
            </p>
          )}

          {!esCustodia && (
            <>
              <label>Frecuencia de visitas (días):</label>

              <input
                type="number"
                disabled={controlesBloqueados}
                min="1"
                step="1"
                value={form.frecuencia ?? ""}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    frecuencia: e.target.value,
                  }))
                }
                style={inputStyle}
              />
            </>
          )}

          {esCustodia && (
            <p
              style={{
                marginTop: 0,
                marginBottom: "15px",
                color: "#9fb3c8",
                fontSize: "14px",
                lineHeight: "1.6",
              }}
            >
              La custodia de llaves no incluye visitas ni inspecciones
              de la vivienda. Cualquier servicio adicional requiere
              contratación expresa.
            </p>
          )}

          <label>Técnico responsable:</label>

          <select
            value={form.tecnico_id || ""}
            disabled={controlesBloqueados}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                tecnico_id: e.target.value,
              }))
            }
            style={inputStyle}
          >
            <option value="">Selecciona técnico</option>

            {tecnicos.map((tecnico) => (
              <option key={tecnico.id} value={tecnico.id}>
                {tecnico.nombre}
              </option>
            ))}
          </select>

          <label>Notas:</label>

          <textarea
            value={form.notas || ""}
            disabled={controlesBloqueados}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                notas: e.target.value,
              }))
            }
            style={{
              ...inputStyle,
              minHeight: "90px",
            }}
          />

          <button
            type="button"
            onClick={guardarCambios}
            disabled={procesando || contratoFirmado || cargandoContrato}
            style={{
              marginTop: "20px",
              padding: "14px",
              width: "100%",
              background: "#4db8ff",
              color: "#000",
              borderRadius: "10px",
              border: "none",
              fontWeight: "700",
              fontSize: "17px",
              cursor: procesando ? "wait" : "pointer",
              boxShadow: "0 0 10px rgba(0,153,255,0.4)",
              opacity: procesando ? 0.6 : 1,
            }}
          >
            {procesando ? "Guardando..." : "Guardar cambios"}
          </button>
        </div>
      </div>
    </Menu>
  );
}
